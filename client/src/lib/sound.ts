"use client";

let ctx: AudioContext | null = null;

/** Browsers only allow audio after a user gesture: call this from one. */
export function unlockAudio() {
  try {
    ctx ??= new AudioContext();
    if (ctx.state === "suspended") void ctx.resume();
  } catch {
    // audio not available
  }
}

/** Short synthesized chime: no audio files needed. */
export function playSound(kind: "message" | "match") {
  if (!ctx || ctx.state !== "running") return;
  const notes = kind === "match" ? [523.25, 783.99] : [880, 1174.66];
  const t0 = ctx.currentTime;
  notes.forEach((freq, i) => {
    const osc = ctx!.createOscillator();
    const gain = ctx!.createGain();
    osc.type = "sine";
    osc.frequency.value = freq;
    const t = t0 + i * (kind === "match" ? 0.12 : 0.07);
    gain.gain.setValueAtTime(0.0001, t);
    gain.gain.exponentialRampToValueAtTime(0.15, t + 0.012);
    gain.gain.exponentialRampToValueAtTime(0.0001, t + 0.2);
    osc.connect(gain).connect(ctx!.destination);
    osc.start(t);
    osc.stop(t + 0.22);
  });
}
