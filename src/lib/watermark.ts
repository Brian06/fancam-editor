/**
 * The one place that draws the watermark. The preview, the style tiles and the
 * exporter all call it, so what you see is what you get. Works in a Worker too.
 */
export const LOOKS = ['shadow', 'outline', 'sticker', 'tape'] as const;
export type Look = (typeof LOOKS)[number];
export const FONTS = { figtree: 'Figtree Variable', unbounded: 'Unbounded Variable', caveat: 'Caveat Variable' } as const;
export type FontId = keyof typeof FONTS;

export type Align = 0 | 0.5 | 1;
export interface WatermarkStyle {
  name: string;
  look: Look;
  font: FontId;
  color: string;
  /** Text height as a share of the video's shorter side */
  size: number;
  opacity: number;
  /** Which point of the watermark sits on `x`: 0 its left edge, 0.5 its centre, 1 its right edge */
  align: Align;
  /** Anchor and vertical centre, as shares of the frame */
  x: number;
  y: number;
}
export interface Box { x: number; y: number; width: number; height: number }
type Context = CanvasRenderingContext2D | OffscreenCanvasRenderingContext2D;

const INK = '#0b1140';
export const fontString = (font: FontId, px: number) => `700 ${px}px "${FONTS[font]}", sans-serif`;

interface Mark { image: OffscreenCanvas; width: number; height: number }
const cache = new Map<string, Mark>();

/** Draws the name once at full opacity, so overlapping shapes fade as one. */
export function createMark(name: string, look: Look, font: FontId, color: string, px: number): Mark {
  const key = [name, look, font, color, px.toFixed(1)].join('|');
  const hit = cache.get(key);
  if (hit) return hit;

  const measure = new OffscreenCanvas(1, 1).getContext('2d')!;
  measure.font = fontString(font, px);
  const textWidth = measure.measureText(name).width;
  const boxed = look === 'sticker' || look === 'tape';
  const padX = px * (boxed ? 0.55 : 0.12), padY = px * (boxed ? 0.3 : 0.12);
  const width = textWidth + padX * 2, height = px * 1.12 + padY * 2;
  const tilt = look === 'tape' ? -0.05 : 0;
  const bleed = px * 0.4 + Math.abs(Math.sin(tilt)) * width * 0.5;

  const image = new OffscreenCanvas(Math.ceil(width + bleed * 2), Math.ceil(height + bleed * 2));
  const ctx = image.getContext('2d')!;
  ctx.translate(image.width / 2, image.height / 2);
  ctx.rotate(tilt);
  ctx.font = fontString(font, px);
  ctx.textAlign = 'center';
  ctx.textBaseline = 'middle';
  const baseline = px * 0.05;

  if (boxed) {
    ctx.fillStyle = look === 'tape' ? color : INK;
    ctx.beginPath();
    ctx.roundRect(-width / 2, -height / 2, width, height, look === 'tape' ? px * 0.08 : height * 0.32);
    ctx.fill();
  }
  if (look === 'outline') {
    ctx.lineJoin = 'round';
    ctx.lineWidth = px * 0.2;
    ctx.strokeStyle = INK;
    ctx.strokeText(name, 0, baseline);
  }
  if (look === 'shadow') {
    ctx.shadowColor = 'rgb(0 0 0 / .6)';
    ctx.shadowBlur = px * 0.22;
    ctx.shadowOffsetY = px * 0.05;
  }
  ctx.fillStyle = look === 'tape' ? INK : color;
  ctx.fillText(name, 0, baseline);

  const mark = { image, width, height };
  if (cache.size > 40) cache.clear();
  cache.set(key, mark);
  return mark;
}

/** Draws the watermark on a frame and returns where it landed, in pixels. */
export function drawWatermark(ctx: Context, width: number, height: number, style: WatermarkStyle): Box {
  if (!style.name.trim()) return { x: 0, y: 0, width: 0, height: 0 };
  const mark = createMark(style.name, style.look, style.font, style.color, style.size * Math.min(width, height));
  const x = Math.max(0, Math.min(width - mark.width, style.x * width - style.align * mark.width));
  const y = Math.max(0, Math.min(height - mark.height, style.y * height - mark.height / 2));
  ctx.save();
  ctx.globalAlpha = style.opacity;
  ctx.drawImage(mark.image, x - (mark.image.width - mark.width) / 2, y - (mark.image.height - mark.height) / 2);
  ctx.restore();
  return { x, y, width: mark.width, height: mark.height };
}

/** Optional "Part 1/5" label, top left and clear of the apps' own controls. */
export function drawPartLabel(ctx: Context, width: number, height: number, text: string): void {
  const mark = createMark(text, 'sticker', 'figtree', '#ffffff', Math.min(width, height) * 0.045);
  ctx.drawImage(mark.image, width * 0.05 - (mark.image.width - mark.width) / 2, height * 0.12);
}
