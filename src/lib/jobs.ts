import { clip, formatTime, MAX_CLIP, MAX_PART, MIN_LAST_PART, splitParts, type Cut, type Part, type SplitMode } from './parts';
import { APPS, PHONE_APPS, planFor, type App, type Plan } from './quality';
import type { VideoInfo } from './video-info';

export type Kind = 'mark' | 'plain';
export type Version = `${App}-${Kind}`;
export const VERSIONS = APPS.flatMap((app) => [`${app}-mark`, `${app}-plain`] as Version[]);

export interface Job {
  id: string; app: App; kind: Kind; name: string; part: Part; total: number;
  /** original: nothing to do. copy: same picture, only cut. encode: new H.264 file */
  how: 'original' | 'copy' | 'encode';
  plan: Plan; bytes: number;
}

/** Exact copies can only start on a key frame, so each cut moves back to the nearest one. */
export function splitOnKeyFrames(keys: number[], duration: number, mode: SplitMode): Part[] {
  const wanted = splitParts(duration, mode);
  if (wanted.length < 2) return wanted;
  const cutEvery = (step: number) => {
    const parts: Part[] = [];
    let start = 0;
    while (duration - start > MAX_PART) {
      const target = Math.min(start + MAX_PART, Math.max(step * (parts.length + 1), start + 1));
      const cut = keys.filter((k) => k <= target + 1e-6 && k > start + 1e-6).at(-1);
      if (cut === undefined) break;
      parts.push({ index: parts.length + 1, start, end: cut });
      start = cut;
    }
    return [...parts, { index: parts.length + 1, start, end: duration }];
  };
  const parts = cutEvery(wanted[0]!.end), last = parts.at(-1)!;
  // Moving cuts back can leave a tiny extra part, so share the time out evenly instead
  return last.end - last.start < MIN_LAST_PART ? cutEvery(duration / parts.length) : parts;
}

export function buildJobs(info: VideoInfo, keys: number[], versions: Version[], split: SplitMode, cut: Cut): Job[] {
  const { duration, size } = info;
  return VERSIONS.filter((v) => versions.includes(v)).flatMap((version) => {
    const [app, kind] = version.split('-') as [App, Kind];
    const youtube = app === 'youtube', plan = planFor(app, info);
    const short = !youtube && duration > MAX_CLIP;
    // A video that is already the right size and format is best left alone
    const fits = info.codec === 'avc' && Math.min(info.width, info.height) <= PHONE_APPS.shortSide;
    const exact = kind === 'plain' && (youtube || (fits && !short));
    const parts = !youtube ? [clip(duration, cut)] : exact ? splitOnKeyFrames(keys, duration, split) : splitParts(duration, split);
    const rate = exact ? size / duration : (plan.bitrate + 180e3) / 8;
    return parts.map((part): Job => ({
      id: [version, part.start.toFixed(3), part.end.toFixed(3)].join('|'), app, kind, part, total: parts.length, plan,
      name: parts.length > 1 ? `Part ${part.index}` : !short ? 'Full video' : `${cut === 'end' ? 'First' : 'Last'} ${formatTime(MAX_CLIP)}`,
      how: !exact ? 'encode' : parts.length === 1 ? 'original' : 'copy',
      bytes: rate * (part.end - part.start),
    }));
  });
}

export function fileName(source: string, job: Job): string {
  const base = source.replace(/\.[^.]+$/, '').replace(/[^\p{L}\p{N}_-]+/gu, '-');
  const piece = job.total > 1 ? `part${job.part.index}of${job.total}` : job.name.toLowerCase().replace(' video', '').replace(' ', '-').replace(':', 'm');
  return [base, job.app === 'social' ? 'instagram-tiktok' : job.app, piece, job.kind === 'mark' ? 'watermark' : 'clean'].join('_') + '.mp4';
}

/** Sharing may load whole files into memory, so a phone only gets this much at once. A cautious guess, not a documented limit. */
export const MAX_SHARE = 300e6;
/** How many of these files, in order, to save with one tap. Always at least one. */
export function shareCount(sizes: number[]): number {
  let total = 0;
  const over = sizes.findIndex((size) => (total += size) > MAX_SHARE);
  return over < 0 ? sizes.length : Math.max(1, over);
}
