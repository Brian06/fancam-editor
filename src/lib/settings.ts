import { LANGUAGES, type CaptionLanguage } from './captions';
import { VERSIONS, type Version } from './jobs';
import type { Cut, SplitMode } from './parts';
import { FONTS, LOOKS, type Align, type FontId, type Look, type WatermarkStyle } from './watermark';

export interface Settings extends WatermarkStyle {
  split: SplitMode;
  /** Which side of a long video to cut for Instagram and TikTok */
  cut: Cut;
  label: 'off' | 'Part' | 'Parte';
  versions: Version[];
  captionLanguage: CaptionLanguage;
}
export const DEFAULTS: Settings = {
  name: '@costaricaonce', look: 'outline', font: 'figtree', color: '#b9c8ff', size: 0.035, opacity: 0.5, align: 0.5, x: 0.5, y: 0.75,
  split: 'fixed', cut: 'end', label: 'off', versions: ['social-mark', 'youtube-mark'], captionLanguage: 'en',
};
const KEY = 'fancam-settings';
/** The name new visitors used to get. Nobody signs with it, so those people get the current style instead. */
const OLD_NAME = '@youraccount';
const STYLE = ['name', 'look', 'font', 'color', 'size', 'opacity', 'align', 'x', 'y'];
const within = (v: unknown, min: number, max: number, fallback: number) => (typeof v === 'number' && v >= min && v <= max ? v : fallback);
const oneOf = <T extends string>(v: unknown, list: readonly T[], fallback: T): T => (list.includes(v as T) ? (v as T) : fallback);

/** Instagram and TikTok used to be saved separately, so their old names still count. */
function readVersions(raw: unknown): Version[] | null {
  if (!Array.isArray(raw)) return null;
  const names = raw.map((v) => String(v).replace(/^(instagram|tiktok)-/, 'social-'));
  return VERSIONS.filter((v) => names.includes(v));
}

/** Keeps only valid values, so old or edited storage can never break the editor. */
export function cleanSettings(raw: unknown): Settings {
  const r = { ...(raw && typeof raw === 'object' ? raw : {}) } as Record<string, unknown>, d = DEFAULTS;
  if (r.name === OLD_NAME) for (const key of STYLE) delete r[key];
  // Places saved before `align` existed are left edges
  const align = [0, 0.5, 1].includes(r.align as number) ? (r.align as Align) : typeof r.x === 'number' ? 0 : d.align;
  return {
    name: typeof r.name === 'string' ? r.name.slice(0, 30) : d.name,
    look: oneOf<Look>(r.look, LOOKS, d.look),
    font: oneOf<FontId>(r.font, Object.keys(FONTS) as FontId[], d.font),
    color: typeof r.color === 'string' && /^#[0-9a-f]{6}$/i.test(r.color) ? r.color : d.color,
    size: within(r.size, 0.03, 0.12, d.size), opacity: within(r.opacity, 0.2, 1, d.opacity),
    align, x: within(r.x, 0, 1, d.x), y: within(r.y, 0, 1, d.y),
    split: oneOf<SplitMode>(r.split, ['fixed', 'equal', 'full'], d.split),
    cut: oneOf<Cut>(r.cut, ['end', 'beginning'], d.cut),
    label: oneOf(r.label, ['off', 'Part', 'Parte'] as const, d.label),
    versions: readVersions(r.versions) ?? d.versions,
    captionLanguage: oneOf<CaptionLanguage>(r.captionLanguage, LANGUAGES, d.captionLanguage),
  };
}
export function loadSettings(): Settings {
  try { return cleanSettings(JSON.parse(localStorage.getItem(KEY) ?? 'null')); } catch { return { ...DEFAULTS }; }
}
export function saveSettings(settings: Settings): void {
  try { localStorage.setItem(KEY, JSON.stringify(settings)); } catch { /* Private mode: settings last until you leave */ }
}
