import { fileName, MAX_SHARE, shareCount, type Job } from '../lib/jobs';
import { formatSize } from '../lib/quality';
import type { ExportMessage, ExportRequest } from '../workers/export.worker';

export type Status = 'idle' | 'queued' | 'busy' | 'ready' | 'saved' | 'stale' | 'failed';
interface Result { status: Status; ratio: number; left: string; look: string; error?: string; name?: string; file?: File; bytes?: number }
interface Hooks {
  source: () => File;
  fps: () => number;
  /** Watermark layer for a job, drawn with the same function as the preview */
  layer: (job: Job) => Promise<ImageBitmap | undefined>;
  /** Changes whenever the watermark would look different */
  look: (job: Job) => string;
  update: (id: string) => void;
}
declare global { interface Window { showDirectoryPicker?: (o?: { id?: string; mode?: 'readwrite'; startIn?: string }) => Promise<FileSystemDirectoryHandle> } }

const TEMP = 'fancam-exports';
const explain = (name: string) => ({
  QuotaExceededError: "There isn't enough free space. Free some up, then try again.",
  NotAllowedError: 'The browser lost access to your folder. Choose it again.',
  NotFoundError: 'The folder or your video has moved. Choose it again.',
  NotReadableError: 'Your video changed or moved while we were reading it. Choose it again.',
  AudioError: "This browser can't read the sound, so we stopped instead of making a silent file. Try the latest Chrome on a computer.",
  EncodingError: 'The browser stopped making this video. Try again and keep this page open. If it fails again, use Chrome on a computer.',
  StorageError: "This tab can't store files. If it's a private tab, open this page in a normal one.",
  NotSupportedError: "This browser can't make this video. Try the latest Chrome or Edge on a computer.",
}[name] ?? 'Something went wrong. Close other apps or tabs, then try again.');
const CLEAR = ['QuotaExceededError', 'NotAllowedError', 'NotFoundError', 'StorageError', 'AudioError'];
/** Adds the browser's own words when ours don't pin down the cause, so a screenshot is enough to look into it. */
const describe = (e: Error) => explain(e.name) + (CLEAR.includes(e.name) ? '' : ` Details: ${e.name}, ${e.message || 'no message'}`.slice(0, 220));

export class Exporter {
  folder: FileSystemDirectoryHandle | null = null;
  readonly usesFolder = typeof window.showDirectoryPicker === 'function';
  /** Phones get the share sheet, which can save to the photo library. */
  readonly shares = !this.usesFolder && matchMedia('(pointer: coarse)').matches && typeof navigator.canShare === 'function';
  private results = new Map<string, Result>();
  private queue: Job[] = [];
  private current: { job: Job; worker: Worker } | null = null;
  private lock: WakeLockSentinel | null = null;
  private saving = false;
  constructor(private hooks: Hooks) {
    void this.clearTemp();
    document.addEventListener('visibilitychange', () => { if (!document.hidden && this.current) void this.keepAwake(); });
    addEventListener('beforeunload', (e) => { if (this.current) e.preventDefault(); });
  }
  get running() { return this.current !== null || this.queue.length > 0; }

  state(job: Job): Result {
    if (job.how === 'original') return { status: 'ready', ratio: 1, left: '', look: '' };
    const r = this.results.get(job.id);
    if (!r) return { status: 'idle', ratio: 0, left: '', look: '' };
    if ((r.status === 'ready' || r.status === 'saved') && r.look !== this.hooks.look(job)) return { ...r, status: 'stale' };
    return r;
  }
  private set(job: Job, change: Partial<Result>) {
    this.results.set(job.id, { status: 'idle', ratio: 0, left: '', look: '', ...this.results.get(job.id), ...change });
    this.hooks.update(job.id);
  }
  /** Asks where to save. Must run straight from a click. Returns false if the person backs out. */
  async chooseFolder(): Promise<boolean> {
    if (!window.showDirectoryPicker) return true;
    try { this.folder = await window.showDirectoryPicker({ id: 'fancam', mode: 'readwrite', startIn: 'downloads' }); return true; }
    catch (e) { if ((e as Error).name === 'AbortError') return false; throw e; }
  }
  async add(jobs: Job[]) {
    if (this.usesFolder && !this.folder && !(await this.chooseFolder())) return;
    for (const job of jobs) {
      if (job.how === 'original' || ['busy', 'queued'].includes(this.state(job).status)) continue;
      this.queue.push(job); this.set(job, { status: 'queued', ratio: 0, left: '', error: undefined });
    }
    if (!this.current) void this.next();
  }
  cancel(job?: Job) {
    for (const q of this.queue.filter((q) => !job || q.id === job.id)) this.set(q, { status: 'idle' });
    this.queue = job ? this.queue.filter((q) => q.id !== job.id) : [];
    if (this.current && (!job || this.current.job.id === job.id)) this.current.worker.postMessage({ type: 'cancel' });
  }
  /** Forgets everything when another video is opened. */
  reset() { this.cancel(); this.results.clear(); void this.clearTemp(); }

  private async next(): Promise<void> {
    const job = this.queue.shift();
    if (!job) { this.current = null; await this.lock?.release().catch(() => {}); this.lock = null; this.hooks.update(''); return; }
    const worker = new Worker(new URL('../workers/export.worker.ts', import.meta.url), { type: 'module' });
    this.current = { job, worker };
    const look = this.hooks.look(job), started = performance.now();
    let made: { folder: FileSystemDirectoryHandle; name: string } | null = null;
    this.set(job, { status: 'busy', ratio: 0, left: 'Starting', look });
    void this.keepAwake();
    try {
      const folder = this.folder ?? await this.temp(), name = await freeName(folder, fileName(this.hooks.source().name, job));
      const target = await folder.getFileHandle(name, { create: true });
      made = { folder, name };
      const layer = job.kind === 'mark' ? await this.hooks.layer(job) : undefined;
      const end = await new Promise<ExportMessage>((resolve) => {
        worker.onmessage = ({ data }: MessageEvent<ExportMessage>) => {
          if (data.type !== 'progress') return resolve(data);
          const seconds = (performance.now() - started) / 1000;
          this.set(job, { ratio: data.ratio, left: seconds > 2 && data.ratio > 0.01 ? timeLeft((seconds / data.ratio) * (1 - data.ratio)) : 'Working out the time' });
        };
        worker.onerror = (e) => resolve({ type: 'error', name: 'Error', message: e.message });
        const request: ExportRequest = { type: 'start', file: this.hooks.source(), start: job.part.start, end: job.part.end, copy: job.how === 'copy', plan: job.plan, fps: this.hooks.fps(), layer, target: this.folder ? target : { folder: TEMP, name } };
        worker.postMessage(request, layer ? [layer] : []);
      });
      if (end.type === 'error') throw Object.assign(new Error(end.message), { name: end.name });
      if (end.type === 'cancelled') { await remove(made); this.set(job, { status: 'idle' }); }
      else { const file = await target.getFile(); this.set(job, { status: this.folder ? 'saved' : 'ready', ratio: 1, file: new File([file], name, { type: 'video/mp4' }), name, bytes: file.size }); }
    } catch (e) {
      const error = e as Error;
      console.error('Export failed', error);
      if (made) await remove(made);
      if (['NotAllowedError', 'NotFoundError'].includes(error.name)) this.folder = null;
      this.set(job, { status: 'failed', error: describe(error) });
    } finally { worker.terminate(); }
    return this.next();
  }
  /** Finished files that still need saving, as many as one tap can handle. */
  toSave(jobs: Job[]): Job[] {
    if (this.usesFolder) return [];
    const ready = jobs.filter((j) => j.how !== 'original' && this.state(j).status === 'ready');
    return this.shares ? ready.slice(0, shareCount(ready.map((j) => this.results.get(j.id)?.bytes ?? 0))) : ready;
  }
  /** Shares or downloads finished files, for browsers that can't save to a folder. Must run straight from a tap. */
  async save(jobs: Job[]) {
    const done = jobs.flatMap((job) => { const file = this.results.get(job.id)?.file; return file ? [{ job, file }] : []; });
    const files = done.map((d) => d.file);
    if (!files.length || this.saving) return;
    this.saving = true;
    try {
      if (this.shares && files.reduce((n, f) => n + f.size, 0) <= MAX_SHARE && navigator.canShare({ files })) {
        try { await navigator.share({ files }); for (const { job } of done) this.set(job, { status: 'saved' }); return; }
        catch (e) { if ((e as Error).name === 'AbortError') return; console.error('Sharing failed, downloading instead', e); }
      }
      for (const { job, file } of done) {
        const url = URL.createObjectURL(file), link = Object.assign(document.createElement('a'), { href: url, download: file.name, hidden: true });
        document.body.append(link); link.click(); link.remove();
        setTimeout(() => URL.revokeObjectURL(url), 10 * 60_000);
        this.set(job, { status: 'saved' });
      }
    } finally { this.saving = false; }
  }
  private async temp() {
    try { return await (await navigator.storage.getDirectory()).getDirectoryHandle(TEMP, { create: true }); }
    catch (e) { throw Object.assign(new Error((e as Error).message), { name: (e as Error).name === 'QuotaExceededError' ? 'QuotaExceededError' : 'StorageError' }); }
  }
  private async clearTemp() { try { await (await navigator.storage.getDirectory()).removeEntry(TEMP, { recursive: true }); } catch { /* Nothing left over */ } }
  private async keepAwake() { try { this.lock = await navigator.wakeLock?.request('screen') ?? null; } catch { /* Not available */ } }
}
async function remove({ folder, name }: { folder: FileSystemDirectoryHandle; name: string }) { await folder.removeEntry(name).catch(() => {}); }
/** Never replaces a file that is already in the folder. */
async function freeName(folder: FileSystemDirectoryHandle, name: string): Promise<string> {
  for (let i = 1; ; i++) {
    const tryName = i === 1 ? name : name.replace(/\.mp4$/, ` (${i}).mp4`);
    try { await folder.getFileHandle(tryName); } catch (e) { if ((e as Error).name === 'NotFoundError') return tryName; if ((e as Error).name !== 'TypeMismatchError') throw e; }
  }
}
const timeLeft = (s: number) => (s < 60 ? `${Math.max(1, Math.ceil(s / 5) * 5)} s left` : `${Math.ceil(s / 60)} min left`);
export const doneSize = (bytes?: number) => (bytes ? formatSize(bytes) : '');
