"use client";

import type { Conversion, Input, InputVideoTrack } from "mediabunny";

export const VIDEO_SECONDS = 60;
/** The server refuses anything bigger (server/src/videos.ts). */
const MAX_BYTES = 10 * 1024 * 1024;
/** What we aim for, so the result stays under the limit even when the phone's encoder overshoots a little. */
const AIM_BYTES = 8.8 * 1024 * 1024;
const VIDEO_BPS = 1_600_000;
const AUDIO_BPS = 96_000;
/** Sound that is already about this small is kept exactly as it is. */
const SMALL_AUDIO_BPS = 100_000;

export type VideoProblem = "not_video" | "cant_shrink" | "too_heavy" | "shrink_failed";
export class VideoError extends Error {
  constructor(public problem: VideoProblem) {
    super(problem);
  }
}

export interface SmallVideo {
  blob: Blob;
  /** A small picture from the start of the video. */
  thumb: Blob | null;
  /** The browser couldn't keep the sound. */
  silent: boolean;
}

async function pictureFrom(track: InputVideoTrack, at: number): Promise<Blob | null> {
  const { CanvasSink } = await import("mediabunny");
  const wide = (await track.getDisplayWidth()) > (await track.getDisplayHeight());
  const sink = new CanvasSink(track, wide ? { width: 480 } : { height: 480 });
  const canvas = ((await sink.getCanvas(at)) ?? (await sink.getCanvas(await track.getFirstTimestamp())))?.canvas;
  if (!canvas) return null;
  if ("convertToBlob" in canvas) return canvas.convertToBlob({ type: "image/jpeg", quality: 0.8 });
  return new Promise((resolve) => canvas.toBlob(resolve, "image/jpeg", 0.8));
}

/** The part of a video to keep, in seconds from its start. */
export interface Clip {
  from: number;
  to: number;
}

/** A video to take small pictures from. */
export interface Film {
  /** In seconds. */
  length: number;
  /** The picture around a moment. Null if there is none, or if nobody is waiting for it anymore when its turn comes. */
  frame: (time: number, wanted: () => boolean) => Promise<CanvasImageSource | null>;
  close: () => void;
}

/** Where a video begins. Sound may start a moment before 0; players skip that, so we do too. */
const beginning = async (input: Input) => Math.max(await input.getFirstTimestamp(), 0);

export async function openFilm(file: File): Promise<Film> {
  const mb = await import("mediabunny");
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  try {
    const track = await input.getPrimaryVideoTrack();
    if (!track) throw new VideoError("not_video");
    const start = await beginning(input);
    const length = (await input.computeDuration()) - start;
    const sink = new mb.CanvasSink(track, { width: 88, height: 112, fit: "cover" });
    const packets = new mb.EncodedPacketSink(track);
    const done = new Map<number, CanvasImageSource>();
    let line: Promise<unknown> = Promise.resolve();
    const take = async (time: number) => {
      // The nearest full picture before it: the ones in between need many others decoded first.
      const at = (await packets.getKeyPacket(start + time))?.timestamp ?? (await track.getFirstTimestamp());
      const picture = done.get(at) ?? (await sink.getCanvas(at))?.canvas ?? null;
      if (picture) done.set(at, picture);
      return picture;
    };
    return {
      length,
      // One at a time, as phones can only decode a few videos at once.
      frame: (time, wanted) => {
        const next = line.then(() => (wanted() ? take(time) : null)).catch(() => null);
        line = next;
        return next;
      },
      close: () => input.dispose(),
    };
  } catch (err) {
    input.dispose();
    throw err;
  }
}

/**
 * Makes a video small enough for a story, on this device: the chosen part (or the first minute), at most 720p (H.264, which every phone
 * plays), under 10 MB. Uses the phone's own video hardware, so it's usually faster than the video is long.
 * The place and other details the camera stored are left out.
 */
export async function shrinkVideo(
  file: File,
  clip: Clip | null,
  onProgress: (part: number) => void,
  signal: AbortSignal,
): Promise<SmallVideo> {
  const mb = await import("mediabunny");
  signal.throwIfAborted();
  const input = new mb.Input({ source: new mb.BlobSource(file), formats: mb.ALL_FORMATS });
  let running: Conversion | null = null;
  const stop = () => void running?.cancel();
  signal.addEventListener("abort", stop);
  try {
    const video = await input.getPrimaryVideoTrack().catch(() => null);
    if (!video) throw new VideoError("not_video");
    const start = (await beginning(input)) + (clip?.from ?? 0);
    const length = Math.min((await input.computeDuration()) - start, clip ? clip.to - clip.from : VIDEO_SECONDS, VIDEO_SECONDS);
    const [w, h] = [await video.getDisplayWidth(), await video.getDisplayHeight()];
    const stats = await video.computePacketStats(120);
    const thumb = await pictureFrom(video, start + Math.min(0.5, length / 2)).catch(() => null);

    const canAac = await mb.canEncodeAudio("aac", { numberOfChannels: 2, sampleRate: 48_000 });
    const audio = await input.getPrimaryAudioTrack();
    const isAac = (await audio?.getCodec()) === "aac";
    const audioBps = audio ? (await audio.computePacketStats(200)).averageBitrate : 0;
    // Downloaded clips often have a kind of AAC that iPhones play but won't decode for a web page, so there's always
    // another way to try: "keep" takes the sound over untouched, "shrink" makes it smaller, "drop" leaves it out.
    const ways: ("keep" | "shrink" | "drop")[] = ["drop"];
    if (isAac) ways.unshift("keep");
    if (audio && canAac) ways.splice(isAac && audioBps <= SMALL_AUDIO_BPS ? 1 : 0, 0, "shrink");
    const room = (AIM_BYTES * 8) / length - (audio ? AUDIO_BPS : 0);
    // Never more than the original had: that only adds size.
    const bps = Math.min(VIDEO_BPS, room, Math.max(stats.averageBitrate, 250_000));
    // Nearly always the first one fits. With a lot of movement and noise an encoder can't go as low as it's asked to:
    // then a smaller picture and fewer frames are what brings the size down.
    const attempts = [
      { side: bps >= 1_200_000 ? 1280 : 1024, fps: 30, part: 1 },
      { side: 854, fps: 24, part: 0.6 },
      { side: 640, fps: 15, part: 0.4 },
    ];
    const convert = async ({ side, fps, part }: (typeof attempts)[number], sound: (typeof ways)[number]) => {
      const scale = Math.min(1, side / Math.max(w, h));
      const even = (n: number) => Math.max(2, Math.round((n * scale) / 2) * 2);
      const target = new mb.BufferTarget();
      running = await mb.Conversion.init({
        input,
        output: new mb.Output({ format: new mb.Mp4OutputFormat({ fastStart: "in-memory" }), target }),
        tracks: "primary",
        trim: { start, end: start + length },
        copy: { boundaryPolicy: "shrink" }, // sound that's kept can't begin before the picture
        tags: {},
        video: {
          codec: "avc",
          width: even(w),
          height: even(h),
          fit: "fill", // same shape, only rounded to even numbers
          frameRate: stats.averagePacketRate > fps + 2 ? fps : undefined,
          quality: new mb.Quality({ bitrate: Math.round(bps * part) }),
          allowTransformationMetadata: false,
          forceTranscode: true,
        },
        audio:
          sound === "shrink"
            ? { codec: "aac", quality: new mb.Quality({ bitrate: AUDIO_BPS }), forceTranscode: true }
            : { discard: sound === "drop" },
      });
      signal.throwIfAborted();
      const has = (type: "video" | "audio") => running!.utilizedTracks.some((t) => t.type === type);
      if (!running.isValid || !has("video")) throw new VideoError("cant_shrink");
      if (sound !== "drop" && !has("audio")) throw new Error("the sound can't be used this way");
      running.onProgress = (p) => onProgress(p);
      await running.execute();
      return target.buffer;
    };

    for (const attempt of attempts) {
      let buffer: ArrayBuffer | null = null;
      while (!buffer) {
        try {
          buffer = await convert(attempt, ways[0]);
        } catch (err) {
          signal.throwIfAborted();
          if (err instanceof VideoError || ways.length === 1) throw err;
          console.warn(`"${ways.shift()}" didn't work for this sound, trying "${ways[0]}"`, err);
        }
      }
      if (buffer.byteLength <= MAX_BYTES) {
        return { blob: new Blob([buffer], { type: "video/mp4" }), thumb, silent: !!audio && ways[0] === "drop" };
      }
    }
    throw new VideoError("too_heavy");
  } catch (err) {
    signal.throwIfAborted();
    if (err instanceof VideoError) throw err;
    console.error("shrinking the video failed", err);
    throw new VideoError("shrink_failed");
  } finally {
    signal.removeEventListener("abort", stop);
    input.dispose();
  }
}
