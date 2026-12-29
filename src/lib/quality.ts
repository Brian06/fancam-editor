import type { VideoInfo } from './video-info';

/** Instagram and TikTok take the same file, so they share one: `social`. */
export const APPS = ['social', 'youtube'] as const;
export type App = (typeof APPS)[number];
export interface Plan { width: number; height: number; bitrate: number }
type Source = Pick<VideoInfo, 'width' | 'height' | 'fps' | 'bitrate' | 'codec'>;

const MAX_BITRATE = 160e6;
/** Instagram's API allows up to 1920 px wide and 25 Mbps, so 20 leaves room for peaks.
 *  https://developers.facebook.com/docs/instagram-platform/instagram-graph-api/reference/ig-user/media
 *  TikTok recommends H.264 but publishes no bitrate, so it uses the same values.
 *  https://developers.tiktok.com/doc/content-posting-api-media-requirements */
export const PHONE_APPS = { shortSide: 1080, normal: 14e6, high: 20e6 };

const even = (n: number) => Math.max(2, Math.round(n / 2) * 2);

/** Picture size and bitrate for a re-encoded H.264 file: full size for YouTube, 1080p for the others. */
export function planFor(app: App, source: Source): Plan {
  const { width, height, fps } = source;
  if (app === 'youtube') {
    const fromSource = source.bitrate * (source.codec === 'avc' ? 1.15 : 1.5);
    return { width: even(width), height: even(height), bitrate: Math.round(Math.min(MAX_BITRATE, Math.max(width * height * fps * 0.12, fromSource))) };
  }
  const scale = Math.min(1, PHONE_APPS.shortSide / Math.min(width, height));
  return { width: even(width * scale), height: even(height * scale), bitrate: fps > 40 ? PHONE_APPS.high : PHONE_APPS.normal };
}
export function formatSize(bytes: number): string {
  return bytes >= 1e9 ? `${(bytes / 1e9).toFixed(1)} GB` : `${Math.max(1, Math.round(bytes / 1e6))} MB`;
}
