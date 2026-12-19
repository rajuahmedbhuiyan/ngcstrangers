import { BufferSource, Input, MP4 } from "mediabunny";

export const VIDEO_MAX = 10 * 1024 * 1024;
/** A minute, and a little for the last frame. */
const SECONDS_MAX = 61;
const SIDE_MAX = 1920;

/**
 * Checks a video the browser already shrank: an MP4 every phone can play, at most a minute long. Returns its real size
 * and length, or null if it isn't that.
 */
export async function readVideo(data: Buffer): Promise<{ w: number; h: number; duration: number } | null> {
  if (data.length > VIDEO_MAX || data.toString("latin1", 4, 8) !== "ftyp") return null;
  const input = new Input({ source: new BufferSource(new Uint8Array(data)), formats: [MP4] });
  try {
    const video = await input.getPrimaryVideoTrack();
    if (!video || (await video.getCodec()) !== "avc") return null;
    const [w, h, duration] = [await video.getDisplayWidth(), await video.getDisplayHeight(), await input.computeDuration()];
    if (!(w > 0 && h > 0 && Math.max(w, h) <= SIDE_MAX && duration > 0 && duration <= SECONDS_MAX)) return null;
    return { w, h, duration };
  } catch {
    return null;
  } finally {
    input.dispose();
  }
}
