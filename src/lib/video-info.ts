import { ALL_FORMATS, BlobSource, CanvasSink, EncodedPacketSink, Input, type InputVideoTrack } from 'mediabunny';

export interface VideoInfo {
  width: number; height: number; fps: number; duration: number; size: number;
  /** Video bitrate in bits per second */
  bitrate: number;
  codec: string | null; hdr: boolean; canDecode: boolean;
  audio: 'ok' | 'none' | 'unsupported';
  /** Sound tracks the browser can't use, such as Apple's spatial audio */
  extraAudio: number;
}
export interface OpenVideo { file: File; input: Input; track: InputVideoTrack; info: VideoInfo }
export class VideoError extends Error {}

export async function openVideo(file: File): Promise<OpenVideo> {
  const input = new Input({ source: new BlobSource(file), formats: ALL_FORMATS });
  try {
    if (!(await input.canRead())) throw new VideoError("This file isn't a video we can read. Try a MOV or MP4 straight from your camera.");
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new VideoError('This file has no picture, only sound. Pick a video file instead.');
    const [width, height, duration, codec, hdr, canDecode, stats, rate, audioTracks] = await Promise.all([
      track.getDisplayWidth(), track.getDisplayHeight(), track.computeDuration(), track.getCodec(), track.hasHighDynamicRange(),
      track.canDecode(), track.computePacketStats(300), track.computeFrameRateMetrics(), input.getAudioTracks(),
    ]);
    const usable = await Promise.all(audioTracks.map(async (t) => (await t.getCodec()) !== null));
    const good = usable.filter(Boolean).length;
    const info: VideoInfo = {
      width, height, duration, codec, hdr, canDecode, size: file.size,
      fps: rate.bestGuessFrameRate || stats.averagePacketRate,
      // The first packets can be unusually large or small, so never go above the whole file's rate
      bitrate: Math.min(stats.averageBitrate || Infinity, (file.size * 8) / duration),
      audio: good ? 'ok' : audioTracks.length ? 'unsupported' : 'none',
      extraAudio: good ? audioTracks.length - good : 0,
    };
    return { file, input, track, info };
  } catch (error) {
    input.dispose();
    if (error instanceof VideoError) throw error;
    throw new VideoError("We couldn't open this video. It may be damaged or still downloading from iCloud. Save it to your device and try again.", { cause: error });
  }
}

export interface Warning { id: string; title: string; text: string }
export function getWarnings(info: VideoInfo): Warning[] {
  const list: Warning[] = [];
  if (!info.canDecode) list.push({ id: 'codec', title: "This browser can't open this video format", text: 'Try the latest Chrome or Edge on a computer, or Safari on a Mac.' });
  if (Math.min(info.width, info.height) <= 720) list.push({ id: 'small', title: 'This looks like a compressed copy', text: 'Your phone probably shrank it. On iPhone, save the original to Files and pick it from there.' });
  if (info.audio === 'none') list.push({ id: 'silent', title: 'This video has no sound', text: 'Your files will be silent too.' });
  if (info.audio === 'unsupported') list.push({ id: 'audio', title: "This browser can't read the sound", text: 'Try the latest Chrome on a computer before you export.' });
  return list;
}

/** Yields small frames from nearby key frames, which is quick even for 4K video. */
export async function* thumbnails(track: InputVideoTrack, duration: number, count: number, height = 240) {
  const packets = new EncodedPacketSink(track);
  const canvases = new CanvasSink(track, { height, fit: 'contain' });
  for (let i = 0; i < count; i++) {
    const time = ((i + 0.5) / count) * duration;
    const key = await packets.getKeyPacket(time, { metadataOnly: true });
    const frame = await canvases.getCanvas(key?.timestamp ?? time);
    if (frame) yield { time, canvas: frame.canvas };
  }
}

/** Times of every key frame, the only places an exact copy can be cut. */
export async function keyFrameTimes(track: InputVideoTrack, onTime?: (seconds: number) => void): Promise<number[]> {
  const sink = new EncodedPacketSink(track), times: number[] = [];
  for (let p = await sink.getFirstKeyPacket({ metadataOnly: true }); p; p = await sink.getNextKeyPacket(p, { metadataOnly: true })) { times.push(p.timestamp); onTime?.(p.timestamp); }
  return times;
}
