import {
  ALL_FORMATS, AudioSampleSink, AudioSampleSource, BlobSource, EncodedAudioPacketSource, EncodedPacketSink, EncodedVideoPacketSource,
  Input, Mp4OutputFormat, Output, Quality, StreamTarget, VideoSample, VideoSampleSink, VideoSampleSource,
  type InputAudioTrack, type InputVideoTrack, type StreamTargetChunk,
} from 'mediabunny';
import type { Plan } from '../lib/quality';

export interface ExportRequest {
  type: 'start'; file: File; start: number; end: number; copy: boolean; plan: Plan; fps: number;
  /** Watermark layer at output size, already drawn by the shared draw function */
  layer?: ImageBitmap;
  /** A file in the person's folder, or a path in the browser's private storage. The worker opens private files itself:
   *  they support fast direct writes, and some browsers can't send a file handle to a worker. */
  target: FileSystemFileHandle | { folder: string; name: string };
}
export type ExportMessage = { type: 'progress'; ratio: number } | { type: 'done' } | { type: 'cancelled' } | { type: 'error'; name: string; message: string };

const post = (m: ExportMessage) => self.postMessage(m);
class Cancelled extends Error {}
let cancelled = false;
const check = () => { if (cancelled) throw new Cancelled(); };
let lastPost = 0;
const progress = (ratio: number) => { const now = performance.now(); if (now - lastPost > 200) { lastPost = now; post({ type: 'progress', ratio: Math.max(0, Math.min(1, ratio)) }); } };

/** Worker-only API that the page's DOM types leave out */
interface WorkerFileHandle extends FileSystemFileHandle {
  createSyncAccessHandle(): Promise<{ write(data: Uint8Array<ArrayBuffer>, o: { at: number }): number; truncate(size: number): void; flush(): void; close(): void }>;
}
interface Destination { stream: WritableStream<StreamTargetChunk>; discard: () => Promise<void> }
async function openTarget(target: ExportRequest['target']): Promise<Destination> {
  if ('createWritable' in target) {
    const file = await target.createWritable();
    // Wrapped so a cancelled export never replaces the file with a half-written one
    return { stream: new WritableStream({ write: (c) => file.write(c as unknown as WriteParams), close: () => file.close(), abort: () => file.abort() }), discard: () => file.abort().catch(() => {}) };
  }
  const folder = await (await navigator.storage.getDirectory()).getDirectoryHandle(target.folder);
  const handle = await folder.getFileHandle(target.name);
  const access = await (handle as WorkerFileHandle).createSyncAccessHandle();
  access.truncate(0);
  let isOpen = true;
  const close = () => { if (isOpen) { isOpen = false; access.flush(); access.close(); } };
  return {
    stream: new WritableStream({
      write(c) { if (access.write(c.data as Uint8Array<ArrayBuffer>, { at: c.position }) !== c.data.byteLength) throw new DOMException('Storage is full', 'QuotaExceededError'); },
      close, abort: close,
    }),
    discard: async () => close(),
  };
}

const EPS = 1e-4;
async function run(r: ExportRequest) {
  const input = new Input({ source: new BlobSource(r.file), formats: ALL_FORMATS });
  const video = (await input.getPrimaryVideoTrack())!;
  const audio = await firstUsableAudio(input);
  const packets = new EncodedPacketSink(video);

  // Count first, so the index fits at the front of the file, as the apps ask
  let first = Infinity, frames = 0;
  const from = await packets.getKeyPacket(r.start + EPS, { metadataOnly: true }) ?? await packets.getFirstKeyPacket({ metadataOnly: true });
  if (!from) throw new Error('No key frame');
  for await (const p of packets.packets(from, undefined, { metadataOnly: true })) {
    if (p.type === 'key' && p.timestamp >= r.end - EPS) break;
    if (p.timestamp >= r.start - EPS && p.timestamp < r.end - EPS) { frames++; first = Math.min(first, p.timestamp); }
  }
  if (!frames) throw new Error('No frames in range');
  check();

  const destination = await openTarget(r.target);
  const output = new Output({ format: new Mp4OutputFormat({ fastStart: 'reserve' }), target: new StreamTarget(destination.stream, { chunked: true, chunkSize: 8 * 2 ** 20 }) });
  try {
    const sound = audio ? await planAudio(audio, first, r.end) : null;
    const videoSource = r.copy
      ? new EncodedVideoPacketSource((await video.getCodec())!)
      : new VideoSampleSource({ codec: 'avc', quality: new Quality({ bitrate: r.plan.bitrate, bitrateMode: 'variable' }), keyFrameInterval: 1, latencyMode: 'quality',
        // Without a rate the encoder assumes 30 fps and doubles the bitrate of 60 fps video. Setting it on the
        // track instead would round every timestamp and lose the phone's variable frame timing.
        onEncoderConfig: (config) => { config.framerate = r.fps; } });
    output.addVideoTrack(videoSource, { maximumPacketCount: frames + 16, ...(r.copy ? { rotation: await video.getRotation() } : {}) });
    if (sound) output.addAudioTrack(sound.source, { maximumPacketCount: sound.count + 64 });
    await output.start();
    await Promise.all([
      (r.copy ? copyVideo(video, videoSource as EncodedVideoPacketSource, from.timestamp, first, r) : encodeVideo(video, videoSource as VideoSampleSource, first, r)).then(() => videoSource.close()),
      sound?.write().then(() => sound.source.close()),
    ]);
    check();
    await output.finalize();
  } catch (error) {
    cancelled = true;
    await output.cancel().catch(() => {});
    await destination.discard();
    throw error;
  } finally { input.dispose(); r.layer?.close(); }
}

async function copyVideo(track: InputVideoTrack, source: EncodedVideoPacketSource, from: number, base: number, r: ExportRequest) {
  const sink = new EncodedPacketSink(track), meta = { decoderConfig: (await track.getDecoderConfig())! };
  const start = (await sink.getKeyPacket(from + EPS))!;
  for await (const p of sink.packets(start)) {
    check();
    if (p.type === 'key' && p.timestamp >= r.end - EPS) break;
    if (p.timestamp < base - EPS || p.timestamp >= r.end - EPS) continue;
    await source.add(p.clone({ timestamp: p.timestamp - base }), meta);
    progress((p.timestamp - base) / (r.end - base));
  }
}

async function encodeVideo(track: InputVideoTrack, source: VideoSampleSource, base: number, r: ExportRequest) {
  const { width, height } = r.plan;
  const canvas = new OffscreenCanvas(width, height), ctx = canvas.getContext('2d', { alpha: false })!;
  ctx.imageSmoothingQuality = 'high';
  for await (const sample of new VideoSampleSink(track).samples(base, r.end - EPS)) {
    try {
      check();
      if (sample.timestamp < base - EPS) continue;
      // Drawing also bakes in the phone's rotation
      sample.draw(ctx, 0, 0, width, height);
      if (r.layer) ctx.drawImage(r.layer, 0, 0);
      const frame = new VideoSample(canvas, { timestamp: sample.timestamp - base, duration: Math.min(sample.duration, r.end - sample.timestamp) });
      try { await source.add(frame); } finally { frame.close(); }
      progress((sample.timestamp - base) / (r.end - base));
    } finally { sample.close(); }
  }
}

async function firstUsableAudio(input: Input): Promise<InputAudioTrack | null> {
  const tracks = await input.getAudioTracks();
  for (const t of tracks) if ((await t.getCodec()) !== null) return t;
  if (tracks.length) throw new DOMException('No readable sound track', 'AudioError');
  return null;
}
interface Sound { source: EncodedAudioPacketSource | AudioSampleSource; count: number; write: () => Promise<void> }
async function planAudio(track: InputAudioTrack, base: number, end: number): Promise<Sound | null> {
  const codec = (await track.getCodec())!;
  if (codec === 'aac' || codec === 'mp3') {
    const sink = new EncodedPacketSink(track);
    let start = (await sink.getPacket(base)) ?? (await sink.getFirstPacket());
    if (!start) return null;
    // Begin on whichever packet is closer, so the shift is at most half a packet (about 0.01 s)
    const next = await sink.getNextPacket(start);
    if (next && Math.abs(next.timestamp - base) < Math.abs(start.timestamp - base)) start = next;
    // Sound that truly begins later keeps its gap
    const shift = Math.abs(start.timestamp - base) <= 0.05 ? start.timestamp : base;
    const source = new EncodedAudioPacketSource(codec), begin = start, meta = { decoderConfig: (await track.getDecoderConfig())! };
    return {
      source, count: Math.ceil((end - base) / Math.max(0.005, start.duration)),
      async write() {
        for await (const p of sink.packets(begin)) {
          check();
          if (p.timestamp - shift >= end - base - p.duration / 2) break;
          await source.add(p.clone({ timestamp: p.timestamp - shift }), meta);
        }
      },
    };
  }
  if (!(await track.canDecode())) throw new DOMException('Sound cannot be decoded', 'AudioError');
  const source = new AudioSampleSource({ codec: 'aac', quality: new Quality({ bitrate: 256e3 }) });
  return {
    source, count: Math.ceil(((end - base) * (await track.getSampleRate())) / 1024),
    async write() {
      for await (const s of new AudioSampleSink(track).samples(base, end)) { check(); s.setTimestamp(Math.max(0, s.timestamp - base)); await source.add(s); s.close(); }
    },
  };
}

self.onmessage = async ({ data }: MessageEvent<ExportRequest | { type: 'cancel' }>) => {
  if (data.type === 'cancel') { cancelled = true; return; }
  try { await run(data); post({ type: 'done' }); }
  catch (e) { const error = e as Error; post(error instanceof Cancelled ? { type: 'cancelled' } : { type: 'error', name: error.name, message: error.message }); }
};
