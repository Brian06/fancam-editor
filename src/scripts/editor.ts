import { buildJobs, type Job, type Version } from '../lib/jobs';
import { APPS, formatSize, planFor } from '../lib/quality';
import { clip, formatTime, MAX_CLIP, splitParts, type Part } from '../lib/parts';
import { loadSettings, saveSettings, type Settings } from '../lib/settings';
import { CaptionWriter } from './captions';
import { doneSize, Exporter } from './exporter';
import { getWarnings, keyFrameTimes, openVideo, thumbnails, VideoError, type OpenVideo } from '../lib/video-info';
import { createMark, drawPartLabel, drawWatermark, fontString, FONTS, type Align, type Box, type FontId } from '../lib/watermark';

const $ = <T extends Element = HTMLElement>(s: string) => document.querySelector<T>(s)!;
const $$ = <T extends Element = HTMLElement>(s: string) => [...document.querySelectorAll<T>(s)];
const settings: Settings = loadSettings();
const video = $<HTMLVideoElement>('[data-video]'), frame = $('[data-frame]'), overlay = $<HTMLCanvasElement>('[data-overlay]'), grab = $('[data-grab]');
const say = (text: string) => { $('[data-live]').textContent = text; };

let open: OpenVideo | null = null, keys: number[] = [], parts: Part[] = [], jobs: Job[] = [], step = 'style', job = 0, url = '';
let shots: { time: number; canvas: HTMLCanvasElement | OffscreenCanvas }[] = [];
let box: Box = { x: 0, y: 0, width: 0, height: 0 };

// ---------- Opening a video
/** Shows the import bar. Without a ratio it only says that something is happening. Null hides it. */
function importing(text: string | null, ratio?: number) {
  const bar = $<HTMLProgressElement>('[data-import-bar]'), label = $('[data-import-text]');
  $('[data-import]').hidden = text === null;
  if (text !== null && label.textContent !== text) label.textContent = text;
  if (ratio === undefined) bar.removeAttribute('value'); else bar.value = ratio;
}
const onTouch = matchMedia('(pointer: coarse)').matches;
async function load(file: File) {
  const mine = ++job, choose = $('[data-choose]'), problem = $('[data-problem]');
  problem.hidden = true;
  choose.textContent = 'Opening your video';
  importing('Opening your video');
  try {
    const next = await openVideo(file);
    if (mine !== job) return next.input.dispose();
    const nextKeys = next.info.canDecode ? await keyFrameTimes(next.track, (t) => { if (mine === job) importing('Opening your video', Math.min(1, t / next.info.duration)); }) : [];
    if (mine !== job) return next.input.dispose();
    exporter.reset(); captions.clear();
    open?.input.dispose();
    open = next; keys = nextKeys; shots = []; jobs = [];
    video.pause();
    if (url) URL.revokeObjectURL(url);
    video.src = url = URL.createObjectURL(file);
    frame.style.setProperty('--ratio', String(next.info.width / next.info.height));
    $('[data-welcome]').hidden = true; $('[data-work]').hidden = false;
    scrollTo(0, 0); importing(null);
    showInfo(); layoutParts(); go('style'); drawOverlay();
    say('Video opened');
    if (next.info.canDecode) await loadShots(next, mine);
  } catch (error) {
    if (mine !== job) return;
    problem.textContent = error instanceof VideoError ? error.message : 'Something went wrong while opening the video. Reload the page and try again.';
    problem.hidden = false;
    if (open) { $('[data-warn]').replaceChildren(notice("We couldn't open that file", problem.textContent)); $('[data-scroll]').scrollTop = 0; }
    if (!(error instanceof VideoError)) console.error(error);
  } finally { if (mine === job) { choose.textContent = 'Choose a video'; importing(null); } }
}
async function loadShots(current: OpenVideo, mine: number) {
  for await (const shot of thumbnails(current.track, current.info.duration, 24)) {
    if (mine !== job) return;
    shots.push(shot); paintShots();
  }
}
function notice(title: string, text: string) {
  const el = document.createElement('div'), body = document.createElement('p'), strong = document.createElement('strong');
  strong.textContent = `${title}. `; body.append(strong, text);
  el.append($<HTMLTemplateElement>('[data-warn-icon]').content.cloneNode(true), body);
  return el;
}
function showInfo() {
  const i = open!.info;
  const facts = [`${i.width} × ${i.height}`, `${Math.round(i.fps * 100) / 100} fps`.replace('59.94', '60').replace('29.97', '30'), formatTime(i.duration), formatSize(i.size), `${Math.round(i.bitrate / 1e6)} Mbps`, i.hdr ? 'HDR' : 'Standard color'];
  $('[data-facts]').replaceChildren(...facts.map((f) => Object.assign(document.createElement('span'), { textContent: f })));
  $('[data-total]').textContent = `of ${formatTime(i.duration)}`;
  $('[data-warn]').replaceChildren(...getWarnings(i).map((w) => notice(w.title, w.text)));
  $<HTMLInputElement>('[data-seek]').max = String(i.duration);
  $('[data-seek]').style.setProperty('--max', String(i.duration));
}
video.addEventListener('error', () => { if (open) $('[data-warn]').replaceChildren(notice("This browser can't play your video", 'Try the latest Chrome or Edge on a computer, or Safari on a Mac.')); });

// ---------- Parts
function layoutParts() {
  parts = splitParts(open!.info.duration, settings.split);
  const longest = Math.max(...parts.map((p) => p.end - p.start));
  $('[data-set]').replaceChildren(...parts.map((p) => {
    const el = document.createElement('button');
    el.type = 'button'; el.className = 'part'; el.dataset.part = String(p.index);
    el.style.setProperty('--share', String((p.end - p.start) / longest));
    el.setAttribute('aria-label', `Part ${p.index}, ${formatTime(p.start)} to ${formatTime(p.end)}`);
    const cells = parts.length === 1 ? 4 : Math.max(1, Math.round((4 * (p.end - p.start)) / longest));
    el.innerHTML = `<span class="part-n">${p.index}</span><span class="film">${'<canvas></canvas>'.repeat(cells)}<i class="playhead" hidden></i></span>`;
    return el;
  }));
  paintShots(); drawTime(); drawExport();
}
function cover(canvas: HTMLCanvasElement, time: number) {
  const shot = shots.reduce<(typeof shots)[number] | null>((a, b) => (!a || Math.abs(b.time - time) < Math.abs(a.time - time) ? b : a), null);
  if (!shot || canvas.dataset.shot === String(shot.time)) return;
  canvas.width = shot.canvas.width; canvas.height = shot.canvas.height;
  canvas.getContext('2d')!.drawImage(shot.canvas, 0, 0);
  canvas.dataset.shot = String(shot.time);
}
function paintShots() {
  $$('[data-part]').forEach((el, n) => {
    const p = parts[n]!, cells = [...el.querySelectorAll('canvas')];
    cells.forEach((c, i) => cover(c, p.start + ((i + 0.5) / cells.length) * (p.end - p.start)));
  });
  $$<HTMLCanvasElement>('[data-cover]').forEach((c) => cover(c, Number(c.dataset.cover)));
  if (shots.length < 6 || shots.length === 24) drawLooks();
}
let shownPart = 0;
function drawTime() {
  if (!open) return;
  const time = video.currentTime, now = parts.find((p) => time < p.end - 0.001) ?? parts.at(-1)!;
  $('[data-time]').textContent = formatTime(time);
  const seek = $<HTMLInputElement>('[data-seek]');
  seek.value = String(time); seek.style.setProperty('--v', String(time)); seek.setAttribute('aria-valuetext', formatTime(time));
  for (const el of $$('[data-part]')) {
    const on = Number(el.dataset.part) === now.index, head = el.querySelector<HTMLElement>('.playhead')!;
    el.setAttribute('aria-current', String(on)); head.hidden = !on;
    if (on) { head.style.left = `${1 + ((time - now.start) / (now.end - now.start)) * 98}%`; if (shownPart !== now.index) el.scrollIntoView({ block: 'nearest' }); }
  }
  if (shownPart !== now.index) { shownPart = now.index; drawOverlay(); }
}
$('[data-set]').addEventListener('click', (e) => {
  const el = (e.target as Element).closest<HTMLElement>('[data-part]');
  if (el) { video.currentTime = parts[Number(el.dataset.part) - 1]!.start; }
});
$('[data-seek]').addEventListener('input', (e) => { video.currentTime = Number((e.target as HTMLInputElement).value); });
video.addEventListener('seeking', drawTime);
const tick = () => { drawTime(); if (!video.paused) requestAnimationFrame(tick); };
const playButton = $('[data-play]'), muteButton = $('[data-mute]');
const showPlay = () => { playButton.setAttribute('aria-pressed', String(!video.paused)); playButton.setAttribute('aria-label', video.paused ? 'Play' : 'Pause'); };
video.addEventListener('play', () => { showPlay(); tick(); });
video.addEventListener('pause', showPlay);
const play = () => { video.play().catch(() => say("The video couldn't start")); };
const togglePlay = () => { if (video.paused) play(); else video.pause(); };
playButton.addEventListener('click', togglePlay);
video.addEventListener('click', togglePlay);
// Fills the window instead of using real full screen, which on iPhone would hide the watermark
const expandButton = $('[data-expand]');
function expand(big: boolean) {
  $('.stage').classList.toggle('big', big);
  for (const s of ['.work > .bar', '.panel']) $(s).inert = big;
  expandButton.setAttribute('aria-pressed', String(big)); expandButton.setAttribute('aria-label', big ? 'Make the video smaller' : 'Play the video bigger');
  if (big) play();
}
expandButton.addEventListener('click', () => expand(expandButton.getAttribute('aria-pressed') !== 'true'));
addEventListener('keydown', (e) => { if (e.key === 'Escape' && $('.stage').classList.contains('big')) { expand(false); expandButton.focus(); } });
muteButton.addEventListener('click', () => { video.muted = !video.muted; muteButton.setAttribute('aria-pressed', String(video.muted)); muteButton.setAttribute('aria-label', video.muted ? 'Unmute' : 'Mute'); });

// ---------- Watermark
const hidden = () => step === 'export' && !settings.versions.some((v) => v.endsWith('-mark'));
function drawOverlay() {
  if (!open) return;
  const w = frame.clientWidth, h = frame.clientHeight, dpr = devicePixelRatio;
  if (!w) return;
  overlay.width = Math.round(w * dpr); overlay.height = Math.round(h * dpr);
  const ctx = overlay.getContext('2d')!;
  if (!hidden()) {
    const b = drawWatermark(ctx, overlay.width, overlay.height, settings);
    box = { x: b.x / dpr, y: b.y / dpr, width: b.width / dpr, height: b.height / dpr };
    if (settings.label !== 'off' && parts.length > 1) drawPartLabel(ctx, overlay.width, overlay.height, `${settings.label} ${shownPart || 1}/${parts.length}`);
  }
  grab.hidden = hidden() || !box.width;
  Object.assign(grab.style, { left: `${box.x}px`, top: `${box.y}px`, width: `${box.width}px`, height: `${box.height}px` });
}
function drawLooks() {
  const shot = shots[Math.min(2, shots.length - 1)];
  for (const canvas of $$<HTMLCanvasElement>('[data-look]')) {
    const w = canvas.clientWidth * devicePixelRatio, h = canvas.clientHeight * devicePixelRatio;
    if (!w) continue;
    canvas.width = w; canvas.height = h;
    const ctx = canvas.getContext('2d')!;
    if (shot) {
      const s = Math.max(w / shot.canvas.width, h / shot.canvas.height), sw = shot.canvas.width * s, sh = shot.canvas.height * s;
      ctx.drawImage(shot.canvas, (w - sw) / 2, (h - sh) / 2, sw, sh);
      ctx.fillStyle = '#0b114059'; ctx.fillRect(0, 0, w, h);
    }
    const name = settings.name.trim() || '@you', look = canvas.dataset.look as Settings['look'];
    ctx.font = fontString(settings.font, 100);
    const px = Math.min(h * 0.26, (w * 0.72) / (ctx.measureText(name).width / 100 + 0.5));
    const mark = createMark(name, look, settings.font, settings.color, px);
    ctx.drawImage(mark.image, (w - mark.image.width) / 2, (h - mark.image.height) / 2);
  }
}
let queued = false;
function changed(looks = true) {
  saveSettings(settings);
  if (queued) return;
  queued = true;
  requestAnimationFrame(() => {
    queued = false; drawOverlay();
    if (looks) drawLooks();
    showSpot(); drawJobs();
  });
}
const guide = (sel: string, side: 'left' | 'top', at: number | null) => { const g = $(sel); g.classList.toggle('on', at !== null); if (at !== null) g.style[side] = `${at * 100}%`; };
const alignAt = (x: number): Align => (x < 0.5 ? 0 : x > 0.5 ? 1 : 0.5);
function anchor(x: number) { settings.align = alignAt(x); settings.x = x; }
/** Moves the left edge to `x` and the centre to `y`. */
function moveTo(x: number, y: number, snap: boolean) {
  const w = box.width / frame.clientWidth, h = box.height / frame.clientHeight;
  let gx: number | null = null, gy: number | null = null;
  if (snap) {
    for (const [target, line] of [[0.05, 0.05], [0.5 - w / 2, 0.5], [0.95 - w, 0.95]] as const) if (Math.abs(x - target) < 0.02) { x = target; gx = line; }
    for (const target of [0.2, 0.5, 0.75]) if (Math.abs(y - target) < 0.012) { y = target; gy = target; }
  }
  // On a guide, keep the matching point of the watermark there even if its width changes
  if (gx !== null) anchor(gx); else { settings.align = 0; settings.x = Math.max(0, Math.min(1 - w, x)); }
  settings.y = Math.max(h / 2, Math.min(1 - h / 2, y));
  guide('[data-guide-x]', 'left', gx); guide('[data-guide-y]', 'top', gy);
  changed(false);
}
let hold = { x: 0, y: 0 };
const pointer = (e: PointerEvent) => { const r = frame.getBoundingClientRect(); return { x: (e.clientX - r.left) / r.width, y: (e.clientY - r.top) / r.height }; };
grab.addEventListener('pointerdown', (e) => {
  if (e.button !== 0) return;
  const p = pointer(e);
  hold = { x: p.x - box.x / frame.clientWidth, y: p.y - (box.y + box.height / 2) / frame.clientHeight };
  grab.setPointerCapture(e.pointerId);
});
grab.addEventListener('pointermove', (e) => { if (grab.hasPointerCapture(e.pointerId)) { const p = pointer(e); moveTo(p.x - hold.x, p.y - hold.y, true); } });
grab.addEventListener('lostpointercapture', () => { guide('[data-guide-x]', 'left', null); guide('[data-guide-y]', 'top', null); });
grab.addEventListener('keydown', (e) => {
  const d = ({ ArrowLeft: [-1, 0], ArrowRight: [1, 0], ArrowUp: [0, -1], ArrowDown: [0, 1] } as Record<string, [number, number]>)[e.key];
  if (d) { e.preventDefault(); const s = e.shiftKey ? 0.05 : 0.01; moveTo(box.x / frame.clientWidth + d[0] * s, settings.y + d[1] * s, false); }
});
$$('[data-spot]').forEach((b) => b.addEventListener('click', () => { const [x, y] = b.dataset.spot!.split(',').map(Number) as [number, number]; anchor(x); settings.y = y; changed(false); say(`Watermark moved to ${b.getAttribute('aria-label')!.toLowerCase()}`); }));
function showSpot() {
  $$('[data-spot]').forEach((b) => { const [x, y] = b.dataset.spot!.split(',').map(Number) as [number, number]; b.setAttribute('aria-pressed', String(settings.align === alignAt(x) && Math.abs(x - settings.x) < 0.005 && Math.abs(y - settings.y) < 0.005)); });
}

// ---------- Controls
function showGhost() {
  const app = step === 'style' ? $<HTMLInputElement>('input[name=ghost]:checked').value : '';
  $$('[data-ghost]').forEach((g) => (g.hidden = g.dataset.ghost !== app));
}
function showSettings() {
  $<HTMLInputElement>('[data-set-name]').value = settings.name;
  for (const key of ['look', 'font', 'color', 'split', 'cut', 'label', 'captionLanguage'] as const) $$<HTMLInputElement>(`input[name=${key}]`).forEach((i) => (i.checked = i.value === settings[key]));
  for (const key of ['size', 'opacity'] as const) {
    const el = $<HTMLInputElement>(`[data-range=${key}]`);
    el.value = String(Math.round(settings[key] * 1000) / 10);
    el.style.cssText = `--min:${el.min};--max:${el.max};--v:${el.value}`;
    $(`[data-out=${key}]`).textContent = `${el.value}%`;
  }
  $$<HTMLInputElement>('[data-version]').forEach((i) => (i.checked = settings.versions.includes(i.dataset.version as Version)));
  $('.custom').classList.toggle('on', !$('input[name=color]:checked'));
}
$('[data-work]').addEventListener('input', (e) => {
  const el = e.target as HTMLInputElement;
  if (el.matches('[data-set-name]')) settings.name = el.value;
  else if (el.dataset.range) settings[el.dataset.range as 'size' | 'opacity'] = Number(el.value) / 100;
  else if (el.matches('[data-custom]')) settings.color = el.value;
  else if (el.dataset.version) { const v = el.dataset.version as Version; settings.versions = el.checked ? [...settings.versions, v] : settings.versions.filter((o) => o !== v); }
  else if (el.name === 'ghost') return showGhost();
  else if (el.name in settings) Object.assign(settings, { [el.name]: el.value });
  else return;
  if (el.name === 'split') layoutParts();
  if (el.name === 'cut') video.currentTime = clip(open!.info.duration, settings.cut).start;
  drawExport();
  if (!el.matches('[data-set-name]')) showSettings();
  changed();
});
$$('[data-tool]').forEach((b) => b.addEventListener('click', () => {
  $$('[data-tool]').forEach((o) => o.setAttribute('aria-pressed', String(o === b)));
  $$('[data-tool-panel]').forEach((p) => p.classList.toggle('on', p.dataset.toolPanel === b.dataset.tool));
  drawLooks();
}));

// ---------- Export step
const lookOf = (job: Job) => {
  if (job.kind !== 'mark') return '';
  const { name, look, font, color, size, opacity, align, x, y } = settings;
  return JSON.stringify([name, look, font, color, size, opacity, align, x, y, job.total > 1 ? settings.label : '']);
};
const exporter: Exporter = new Exporter({
  source: () => open!.file,
  fps: () => open!.info.fps,
  look: lookOf,
  update: () => drawJobs(),
  async layer(job) {
    await document.fonts.load(fontString(settings.font, 40), settings.name || '@');
    const { width, height } = job.plan, canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d')!;
    drawWatermark(ctx, width, height, settings);
    if (job.total > 1 && settings.label !== 'off') drawPartLabel(ctx, width, height, `${settings.label} ${job.part.index}/${job.total}`);
    return canvas.transferToImageBitmap();
  },
});
function drawExport() {
  if (!open) return;
  const i = open.info;
  jobs = buildJobs(i, keys, settings.versions, settings.split, settings.cut);
  $('[data-label-row]').hidden = !jobs.some((j) => j.kind === 'mark' && j.total > 1);
  $('[data-long]').hidden = i.duration <= MAX_CLIP;
  $('[data-long-text]').textContent = `Instagram and TikTok get ${formatTime(MAX_CLIP)} of your ${formatTime(i.duration)}. Where should we cut?`;
  for (const cut of ['end', 'beginning'] as const) { const c = clip(i.duration, cut); $(`[data-keeps=${cut}]`).textContent = `Keeps ${formatTime(c.start)} to ${formatTime(c.end)}`; }
  for (const app of APPS) {
    const mine = jobs.filter((j) => j.app === app), box = $(`[data-files=${app}]`), plan = planFor(app, i);
    $(`[data-spec=${app}]`).textContent = mine.some((j) => j.how === 'encode') ? `${plan.width} × ${plan.height}, ${Math.round(plan.bitrate / 1e6)} Mbps` : '';
    const ids = mine.map((j) => j.id).join();
    if (box.dataset.ids === ids) continue;
    box.dataset.ids = ids;
    box.replaceChildren(...(['mark', 'plain'] as const).flatMap((kind) => {
      const list = mine.filter((j) => j.kind === kind);
      if (!list.length) return [];
      const title = document.createElement('p'), ul = document.createElement('ul');
      title.className = 'group';
      const exact = list[0]!.how !== 'encode';
      title.textContent = kind === 'mark' ? `With watermark${i.hdr ? ', standard color' : ''}` : `No watermark, ${exact ? `exact quality${i.hdr ? ' in HDR' : ''}` : i.hdr ? 'standard color' : '1080p'}`;
      ul.append(...list.map((j) => {
        const li = document.createElement('li'), { name } = j;
        li.className = 'file'; li.dataset.job = j.id;
        li.innerHTML = `<canvas data-cover="${(j.part.start + j.part.end) / 2}" aria-hidden="true"></canvas><div><p><strong>${name}</strong> <span class="meta">${name !== 'Full video' ? `${formatTime(j.part.start)} to ${formatTime(j.part.end)}` : formatTime(j.part.end)}, <span data-bytes></span></span></p><p class="state"></p></div><button type="button" class="btn"></button><div class="sticks" role="progressbar" aria-label="Preparing ${name}" aria-valuemin="0" aria-valuemax="100" hidden>${'<i></i>'.repeat(20)}</div>`;
        return li;
      }));
      return [title, ul];
    }));
    if (!mine.length) box.replaceChildren(Object.assign(document.createElement('p'), { className: 'why', textContent: 'Nothing chosen here.' }));
  }
  paintShots(); drawJobs();
}
const buttonText = { idle: 'Prepare', queued: 'Cancel', busy: 'Cancel', ready: 'Save', saved: 'Prepare again', stale: 'Prepare again', failed: 'Try again' } as const;
function drawJobs() {
  if (!open) return;
  for (const li of $$('[data-job]')) {
    const j = jobs.find((o) => o.id === li.dataset.job);
    if (!j) continue;
    const r = exporter.state(j), button = li.querySelector('button')!, sticks = li.querySelector<HTMLElement>('.sticks')!, name = li.querySelector('strong')!.textContent;
    if (li.dataset.status !== r.status && ['saved', 'failed'].includes(r.status)) say(`${name}: ${r.status === 'saved' ? 'saved' : r.error}`);
    li.dataset.status = r.status;
    li.querySelector('.state')!.textContent = {
      idle: 'Not prepared yet', queued: 'Waiting its turn', busy: `${Math.floor(r.ratio * 100)}%, ${r.left.toLowerCase()}`, saved: 'Saved', stale: 'Out of date, settings changed', failed: r.error ?? '',
      ready: j.how === 'original' ? `Upload ${open.file.name} as it is` : 'Ready to save',
    }[r.status];
    li.querySelector('[data-bytes]')!.textContent = doneSize(r.bytes) || formatSize(j.bytes);
    const text = r.status === 'saved' && !exporter.usesFolder ? 'Save again' : buttonText[r.status];
    button.hidden = j.how === 'original'; button.textContent = text; button.setAttribute('aria-label', `${text}: ${name}, ${j.app === 'social' ? 'Instagram and TikTok' : 'YouTube'}, ${j.kind === 'mark' ? 'with watermark' : 'no watermark'}`);
    sticks.hidden = r.status !== 'busy';
    if (!sticks.hidden) { const n = Math.floor(r.ratio * 20); [...sticks.children].forEach((s, k) => (s.className = k < n ? 'on' : k === n ? 'now' : '')); sticks.setAttribute('aria-valuenow', String(Math.floor(r.ratio * 100))); }
  }
  $('[data-folder-row]').hidden = !exporter.folder; $('[data-folder]').textContent = exporter.folder?.name ?? '';
  drawNext();
}
const canStart = () => { if (open?.info.canDecode) return true; showProblem("This browser can't open this video format, so it can't export it. Try the latest Chrome or Edge on a computer."); return false; };
function showProblem(text: string) { const p = $('[data-soon]'); p.textContent = text; p.hidden = !text; }
const captions: CaptionWriter = new CaptionWriter({
  language: () => settings.captionLanguage,
  // Exact copies are cut at slightly different places, so the two versions can have different part counts
  parts: () => [...new Set(jobs.filter((j) => j.app === 'youtube' && j.total > 1).map((j) => j.total))],
  update: () => drawNext(), problem: showProblem, say,
});
$('[data-panel=export]').addEventListener('click', (e) => {
  const j = jobs.find((o) => o.id === (e.target as Element).closest('button')?.closest<HTMLElement>('[data-job]')?.dataset.job);
  if (!j) return;
  const { status } = exporter.state(j);
  if (status === 'busy' || status === 'queued') exporter.cancel(j);
  else if (status === 'ready' || (status === 'saved' && !exporter.usesFolder)) void exporter.save([j]);
  else if (canStart()) exporter.add([j]).catch(() => showProblem("We couldn't open that folder. Choose another one."));
});
$('[data-folder-change]').addEventListener('click', () => { exporter.chooseFolder().then(drawJobs, () => showProblem("We couldn't open that folder. Choose another one.")); });
const waiting = () => jobs.filter((j) => ['idle', 'stale', 'failed'].includes(exporter.state(j).status));

// ---------- Steps
function drawNext() {
  const n = waiting().length, busy = step === 'export' && exporter.running, save = step === 'export' && !n ? exporter.toSave(jobs).length : 0;
  $('[data-keep]').hidden = !(busy && onTouch);
  $('[data-save-help]').hidden = !(exporter.shares && jobs.some((j) => j.how !== 'original' && ['ready', 'saved'].includes(exporter.state(j).status)));
  $('[data-next-text]').textContent = step === 'style' ? 'Continue to export' : step === 'captions' ? (captions.busy ? 'Writing your captions' : captions.done ? 'Write again' : 'Write captions') : busy ? 'Cancel all' : n ? `Prepare ${n === 1 ? '1 file' : `all ${n} files`}` : save ? `Save ${save === 1 ? '1 file' : `${save} files`}` : 'Continue to captions';
  $('[data-next] svg').toggleAttribute('hidden', busy || step === 'captions' || (step === 'export' && (n > 0 || save > 0)));
  $('[data-next]').classList.toggle('quiet', busy);
  $('[data-next]').classList.toggle('writing', step === 'captions' && captions.busy);
  $('[data-next]').setAttribute('aria-disabled', String(step === 'captions' && captions.busy));
}
function go(to: string) {
  step = to;
  $$('[data-panel]').forEach((p) => (p.hidden = p.dataset.panel !== to));
  $$('[data-go]').forEach((b) => (b.dataset.go === to ? b.setAttribute('aria-current', 'step') : b.removeAttribute('aria-current')));
  drawNext();
  $('[data-soon]').hidden = true; $('[data-scroll]').scrollTop = 0;
  if (to === 'captions') captions.prepare();
  drawOverlay(); drawLooks(); showSpot(); showGhost();
}
$$('[data-go]').forEach((b) => b.addEventListener('click', () => go(b.dataset.go!)));
$('[data-next]').addEventListener('click', () => {
  if (step === 'style') return go('export');
  if (step === 'captions') return void captions.write();
  if (exporter.running) return exporter.cancel();
  const list = waiting();
  if (!list.length) { const done = exporter.toSave(jobs); return done.length ? void exporter.save(done) : go('captions'); }
  if (canStart()) exporter.add(list).catch(() => showProblem("We couldn't open that folder. Choose another one."));
});

// ---------- Files, theme, start
$$<HTMLInputElement>('[data-file]').forEach((i) => {
  // A phone copies the video before the page hears about it, and doesn't say how far along it is
  i.addEventListener('click', () => { if (onTouch) importing('Waiting for your video. Your phone makes a copy first, so a long one can take a few minutes. Keep this page open.'); });
  i.addEventListener('cancel', () => importing(null));
  i.addEventListener('change', () => { const f = i.files?.[0]; i.value = ''; if (f) void load(f); else importing(null); });
});
addEventListener('dragover', (e) => { e.preventDefault(); document.body.classList.add('over'); });
addEventListener('dragleave', (e) => { if (!e.relatedTarget) document.body.classList.remove('over'); });
addEventListener('drop', (e) => { e.preventDefault(); document.body.classList.remove('over'); const f = e.dataTransfer?.files[0]; if (f) void load(f); });
$$('[data-theme]').forEach((b) => b.addEventListener('click', () => {
  const meta = $<HTMLMetaElement>('meta[name=color-scheme]'), system = matchMedia('(prefers-color-scheme: dark)').matches ? 'dark' : 'light';
  const wanted = (meta.content === 'light dark' ? system : meta.content) === 'dark' ? 'light' : 'dark';
  meta.content = wanted === system ? 'light dark' : wanted;
  try { if (wanted === system) localStorage.removeItem('color-scheme'); else localStorage.setItem('color-scheme', wanted); } catch { /* Private mode */ }
}));
new ResizeObserver(() => { drawOverlay(); drawLooks(); }).observe(frame);
showSettings();
await Promise.all((Object.keys(FONTS) as FontId[]).map((f) => document.fonts.load(fontString(f, 40), settings.name || '@')));
drawOverlay(); drawLooks();
