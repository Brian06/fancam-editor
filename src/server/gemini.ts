import { ProviderError, type Provider } from './provider';

/** Free tier, and quick enough for the time limit: gemini-helium can take about 20 seconds for the same captions.
 *  https://aistudio.google.com/docs/models */
export const DEFAULT_MODEL = 'gemini-3.5-flash-lite';
const URL = 'https://generativelanguage.googleapis.com/v1beta/interactions';

interface Reply { status?: string; steps?: { type?: string; content?: { type?: string; text?: string }[] }[] }

export function gemini(key: string, model: string, send: typeof fetch): Provider {
  return {
    async generate({ system, input, schema }, signal) {
      const response = await send(URL, {
        method: 'POST', signal,
        headers: { 'content-type': 'application/json', 'x-goog-api-key': key, 'api-revision': '2026-05-20' },
        body: JSON.stringify({
          model, input, system_instruction: system, store: false,
          response_format: { type: 'text', mime_type: 'application/json', schema },
          generation_config: { thinking_level: 'low', max_output_tokens: 4000 },
        }),
      });
      if (!response.ok) {
        await response.body?.cancel();
        throw new ProviderError(response.status === 429 || response.status >= 500 ? 'busy' : 'setup', `Gemini answered ${response.status}`);
      }
      const reply = (await response.json()) as Reply;
      if (reply.status !== 'completed') throw new ProviderError('failed', `Gemini finished as ${reply.status}`);
      const text = (reply.steps ?? []).filter((s) => s.type === 'model_output').flatMap((s) => s.content ?? []).filter((c) => c.type === 'text').map((c) => c.text ?? '').join('');
      try { return JSON.parse(text); } catch { return null; }
    },
  };
}
