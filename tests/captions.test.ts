import { describe, expect, it, vi } from 'vitest';
import { partTitles, readRequest } from '../src/lib/captions';
import { handleCaptions, type Env } from '../src/server/captions';

const env: Env = { GEMINI_API_KEY: 'secret-key', TURNSTILE_SECRET_KEY: 'human-secret' };
const facts = { artist: 'Luna Vega', song: 'Night Bus', event: 'Lima, 05/12/2026', notes: '' };
const good = { title: 'Luna Vega, Night Bus live in Lima', description: 'Night Bus live. What a night.', hashtags: ['#LunaVega', 'NightBus', '#Lima', 'fancam', 'concert'] };
const ask = (body: unknown = {}, headers: Record<string, string> = {}) => new Request('https://app.test/api/captions', {
  method: 'POST', headers: { origin: 'https://app.test', 'content-type': 'application/json', ...headers },
  body: typeof body === 'string' ? body : JSON.stringify({ facts, language: 'en', token: 'ok', ...(body as object) }),
});
const says = (value: unknown, status = 'completed') => Response.json({ status, steps: [{ type: 'thought' }, { type: 'model_output', content: [{ type: 'text', text: typeof value === 'string' ? value : JSON.stringify(value) }] }] });
/** Stands in for the network: Turnstile first, then one Gemini answer after another. */
function net(answers: (() => Response | Promise<Response>)[], human = true) {
  const calls: { url: string; init: RequestInit }[] = [];
  const send = vi.fn(async (url: string, init: RequestInit) => { calls.push({ url, init }); return url.includes('siteverify') ? Response.json({ success: human }) : answers.shift()!(); });
  return { send: send as unknown as typeof fetch, calls, ai: () => calls.filter((c) => c.url.includes('googleapis')) };
}
const run = async (n: ReturnType<typeof net>, request = ask(), e = env) => { const r = await handleCaptions(request, e, n.send); const text = await r.text(); return { status: r.status, body: text ? JSON.parse(text) : null, text }; };

describe('captions endpoint', () => {
  it('returns clean captions and keeps the key in a header', async () => {
    const n = net([() => says({ en: good })]), r = await run(n);
    expect(r.status).toBe(200);
    expect(r.body.en.hashtags).toEqual(['#LunaVega', '#NightBus', '#Lima', '#fancam', '#concert']);
    const { url, init } = n.ai()[0]!, sent = JSON.parse(init.body as string);
    expect(url + init.body + r.text).not.toContain('secret-key');
    expect(sent.store).toBe(false);
    expect(sent.response_format.schema.required).toEqual(['en']);
  });
  it('returns both languages when asked', async () => {
    const r = await run(net([() => says({ en: good, es: { ...good, title: 'Luna Vega en vivo' } })]), ask({ language: 'both' }));
    expect(Object.keys(r.body).sort()).toEqual(['en', 'es']);
  });
  it.each([
    ['4 hashtags', { ...good, hashtags: good.hashtags.slice(1) }], ['repeated hashtags', { ...good, hashtags: ['a', 'A', 'b', 'c', 'd'] }],
    ['an 81 character title', { ...good, title: 'x'.repeat(81) }], ['an invented year', { ...good, description: 'Live in 2024.' }],
    ['an invented number in a hashtag', { ...good, hashtags: ['a', 'b', 'c', 'd', 'tour99'] }], ['no description', { ...good, description: ' ' }],
  ])('tries again after %s', async (_, bad) => {
    const n = net([() => says({ en: bad }), () => says({ en: good })]);
    expect((await run(n)).status).toBe(200);
    expect(n.ai()[1]!.init.body).toContain('fix_from_last_try');
  });
  it('gives up after two bad answers', async () => {
    const n = net([() => says('not json'), () => says('{}')]), r = await run(n);
    expect([r.status, r.body.error, n.ai().length]).toEqual([502, 'failed', 2]);
  });
  it('accepts numbers the person typed, with or without a leading zero', async () => {
    expect((await run(net([() => says({ en: { ...good, description: 'Lima, 5/12/2026.' } })]))).status).toBe(200);
  });
  it.each([
    ['quota', () => new Response('secret details', { status: 429 }), 429, 'busy'], ['overload', () => new Response('', { status: 503 }), 429, 'busy'],
    ['a bad key', () => new Response('secret details', { status: 400 }), 503, 'unavailable'], ['a cut-off answer', () => says({ en: good }, 'incomplete'), 502, 'failed'],
    ['a timeout', () => { throw new DOMException('', 'TimeoutError'); }, 504, 'busy'], ['no network', () => { throw new TypeError('x'); }, 502, 'failed'],
  ] as const)('explains %s without leaking details', async (_, answer, status, error) => {
    const r = await run(net([answer]));
    expect([r.status, r.body]).toEqual([status, { error }]);
  });
  it.each([
    ['another site', ask({}, { origin: 'https://evil.test' }), 403], ['a form post', ask({}, { 'content-type': 'text/plain' }), 415], ['a huge body', ask('x'.repeat(9000)), 400],
    ['broken JSON', ask('{'), 400], ['no facts', ask({ facts: {} }), 400], ['a long field', ask({ facts: { artist: 'x'.repeat(81) } }), 400], ['an unknown language', ask({ language: 'fr' }), 400],
    ['no token', ask({ token: '' }), 403], ['a GET', new Request('https://app.test/api/captions'), 405],
  ])('turns away %s before calling the AI', async (_, request, status) => {
    const n = net([]);
    expect((await run(n, request)).status).toBe(status);
    expect(n.ai()).toHaveLength(0);
  });
  it('turns away bots', async () => { const n = net([], false); expect((await run(n)).status).toBe(403); expect(n.ai()).toHaveLength(0); });
  it('stays closed when a secret is missing', async () => {
    expect((await run(net([]), ask(), { GEMINI_API_KEY: 'k' })).status).toBe(503);
    expect((await run(net([]), ask(), { TURNSTILE_SECRET_KEY: 'k' })).status).toBe(503);
  });
});
describe('caption rules', () => {
  it('needs one real fact', () => { expect(readRequest({ facts: { artist: ' - ' }, language: 'es' })).toBeNull(); expect(readRequest({ facts: { song: '夜' }, language: 'es' })).not.toBeNull(); });
  it('numbers part titles in each language', () => { expect(partTitles('Hola', 2, 'es')).toEqual(['Hola (Parte 1/2)', 'Hola (Parte 2/2)']); expect(partTitles('Hi', 1, 'en')).toEqual([]); });
});
