/** Shared by the page and the server: what goes in, what comes out, and the rules for both. */
export const LANGUAGES = ['es', 'en', 'both'] as const;
export type CaptionLanguage = (typeof LANGUAGES)[number];
export type Lang = 'es' | 'en';
export const LIMITS = { artist: 80, song: 100, event: 160, notes: 400 } as const;
export const MAX_TITLE = 80;
export type Field = keyof typeof LIMITS;
export const FIELDS = Object.keys(LIMITS) as Field[];
export type Facts = Record<Field, string>;
export interface CaptionRequest { facts: Facts; language: CaptionLanguage }
export interface Caption { title: string; description: string; hashtags: string[] }
export type Captions = Partial<Record<Lang, Caption>>;
export type CaptionError = 'bad_input' | 'not_human' | 'busy' | 'unavailable' | 'failed';

export const wanted = (language: CaptionLanguage): Lang[] => (language === 'both' ? ['es', 'en'] : [language]);
const isObject = (v: unknown): v is Record<string, unknown> => typeof v === 'object' && v !== null && !Array.isArray(v);
const tidy = (v: string) => v.normalize('NFC').replace(/[\p{Cc}\p{Cf}]+/gu, (c) => (c.includes('\u200d') ? c : ' ')).replace(/\s+/g, ' ').trim();
export const lengthOf = (text: string) => [...text].length;

/** Returns null unless every field is text within its limit and at least one says something. */
export function readRequest(raw: unknown): CaptionRequest | null {
  if (!isObject(raw) || !isObject(raw.facts) || !LANGUAGES.includes(raw.language as CaptionLanguage)) return null;
  const facts = {} as Facts;
  for (const key of FIELDS) {
    const value = raw.facts[key] ?? '';
    if (typeof value !== 'string') return null;
    facts[key] = tidy(value);
    if (lengthOf(facts[key]) > LIMITS[key]) return null;
  }
  return FIELDS.some((key) => /[\p{L}\p{N}]/u.test(facts[key])) ? { facts, language: raw.language as CaptionLanguage } : null;
}

const numbers = (text: string) => (text.normalize('NFKC').match(/\d+/g) ?? []).map((n) => n.replace(/^0+(?=\d)/, ''));

/** Checks the model's answer. Returns the clean captions, or what was wrong so it can try again. */
export function readCaptions(raw: unknown, request: CaptionRequest): { captions: Captions } | { problem: string } {
  if (!isObject(raw)) return { problem: 'The answer was not a JSON object.' };
  const known = new Set(numbers(Object.values(request.facts).join(' '))), captions: Captions = {};
  for (const lang of wanted(request.language)) {
    const c = raw[lang];
    if (!isObject(c) || typeof c.title !== 'string' || typeof c.description !== 'string' || !Array.isArray(c.hashtags)) return { problem: `"${lang}" is missing fields.` };
    const title = tidy(c.title), description = tidy(c.description);
    if (!title || lengthOf(title) > MAX_TITLE) return { problem: `The ${lang} title must have 1 to ${MAX_TITLE} characters.` };
    if (!description || lengthOf(description) > 500) return { problem: `The ${lang} description must be 2 or 3 short sentences.` };
    const tags = new Map<string, string>();
    for (const t of c.hashtags) {
      const tag = typeof t === 'string' ? t.normalize('NFC').replace(/[^\p{L}\p{M}\p{N}_]/gu, '') : '';
      if (/\p{L}/u.test(tag) && lengthOf(tag) <= 40) tags.set(tag.toLowerCase(), `#${tag}`);
    }
    if (tags.size !== 5 || c.hashtags.length !== 5) return { problem: `The ${lang} hashtags must be exactly 5 different ones.` };
    const hashtags = [...tags.values()];
    const invented = numbers([title, description, ...hashtags].join(' ')).find((n) => !known.has(n));
    if (invented) return { problem: `The number ${invented} is not in the facts. Do not add dates or numbers.` };
    captions[lang] = { title, description, hashtags };
  }
  return { captions };
}

export function partTitles(title: string, count: number, lang: Lang): string[] {
  return count < 2 ? [] : Array.from({ length: count }, (_, i) => `${title.trim()} (${lang === 'es' ? 'Parte' : 'Part'} ${i + 1}/${count})`.trim());
}
