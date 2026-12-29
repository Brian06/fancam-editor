export type SplitMode = 'fixed' | 'equal' | 'full';
export interface Part { index: number; start: number; end: number }

/** Longest YouTube part, and longest Instagram or TikTok video, in seconds. */
export const MAX_PART = 59;
export const MAX_CLIP = 179;
export const MIN_LAST_PART = 3;

export type Cut = 'end' | 'beginning';
/** Shortens a long video by cutting its end or its beginning. */
export function clip(duration: number, cut: Cut): Part {
  const length = Math.min(duration, MAX_CLIP), start = cut === 'beginning' ? duration - length : 0;
  return { index: 1, start, end: start + length };
}

/** Splits a video into parts of at most 59 seconds. A tiny last part falls back to equal parts. */
export function splitParts(duration: number, mode: SplitMode): Part[] {
  if (!(duration > 0)) return [];
  if (mode === 'full') return [{ index: 1, start: 0, end: duration }];
  const count = Math.ceil(duration / MAX_PART);
  const last = duration - (count - 1) * MAX_PART;
  const equal = mode === 'equal' || (count > 1 && last < MIN_LAST_PART);
  const length = equal ? duration / count : MAX_PART;
  return Array.from({ length: count }, (_, i) => ({
    index: i + 1,
    start: i * length,
    end: i === count - 1 ? duration : (i + 1) * length,
  }));
}

export function formatTime(seconds: number): string {
  const s = Math.floor(seconds);
  return `${Math.floor(s / 60)}:${String(s % 60).padStart(2, '0')}`;
}
