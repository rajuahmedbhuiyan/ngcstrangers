"use client";

import { getPrefs } from "./prefs";

let ctx: AudioContext | null = null;

/**
 * Browsers only allow audio after a user gesture: call this from one. Resolves to whether sound can play.
 * On touch screens only the end of a tap counts (touchend / pointerup / click), not pointerdown.
 */
export function unlockAudio(): Promise<boolean> {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "running") return Promise.resolve(true);
    // Older iPhones only unlock once something actually plays inside the gesture: a silent one-sample sound.
    const silent = ctx.createBufferSource();
    silent.buffer = ctx.createBuffer(1, 1, 22050);
    silent.connect(ctx.destination);
    silent.start(0);
    return ctx.resume().then(
      () => ctx!.state === "running",
      () => false,
    );
  } catch {
    return Promise.resolve(false); // audio not available
  }
}

/**
 * Phones pause audio when the screen locks or you switch apps, and it stays paused until the next tap.
 * So every tap gets the chance to wake it up again, while sound is on. Returns the cleanup.
 */
export function keepAudioUnlocked(): () => void {
  const wake = () => {
    if (getPrefs().sound && ctx?.state !== "running") void unlockAudio();
  };
  const events = ["touchend", "pointerup", "click", "keydown"] as const;
  events.forEach((e) => window.addEventListener(e, wake, { passive: true }));
  return () => events.forEach((e) => window.removeEventListener(e, wake));
}

/** Short synthesized chime: no audio files needed. */
export function playSound(kind: "message" | "match") {
  if (!ctx) return;
  // Paused by the browser (e.g. back from another app): some browsers resume without a tap.
  if (ctx.state !== "running") {
    void ctx.resume().then(
      () => ctx!.state === "running" && chime(ctx!, kind),
      () => {},
    );
    return;
  }
  chime(ctx, kind);
}

function chime(ctx: AudioContext, kind: "message" | "match") {
  const notes = kind === "match" ? [523.25, 783.99] : [880, 1174.66];
  const t0 = ctx.currentTime;
  notes.forEach((freq, i) => {
    const osc = ctx.createOscillator();
    const gain = ctx.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const t = t0 + i * (kind === "match" ? 0.12 : 0.07);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.15, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(gain).connect(ctx.destination);
    osc.start(t);
    osc.stop(t + 0.22);
  });
}
