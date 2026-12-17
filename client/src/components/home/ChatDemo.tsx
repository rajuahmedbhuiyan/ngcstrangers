"use client";

import { useEffect, useState } from "react";
import { LogoMark } from "@/components/LogoMark";
import { useMediaQuery } from "@/lib/useMediaQuery";

const LINES = [
  { me: false, text: "heyy, where are you from? 👋" },
  { me: true, text: "Noakhali! you?" },
  { me: false, text: "no way, same 😄" },
  { me: false, text: "ok important question: tea or coffee?" },
  { me: true, text: "tea. always tea ☕" },
];

interface Frame {
  /** how many lines are on screen */
  n: number;
  hold: number;
  typing?: boolean;
  receipt?: "Sent" | "Seen";
  heart?: boolean;
  friends?: boolean;
  out?: boolean;
}

const FRAMES: Frame[] = [
  { n: 0, hold: 600 },
  { n: 0, hold: 1200, typing: true },
  { n: 1, hold: 1300 },
  { n: 2, hold: 700, receipt: "Sent" },
  { n: 2, hold: 500, receipt: "Seen" },
  { n: 2, hold: 1100, receipt: "Seen", typing: true },
  { n: 3, hold: 900 },
  { n: 3, hold: 600, heart: true },
  { n: 3, hold: 1300, heart: true, typing: true },
  { n: 4, hold: 1500, heart: true },
  { n: 5, hold: 800, heart: true, receipt: "Sent" },
  { n: 5, hold: 1100, heart: true, receipt: "Seen" },
  { n: 5, hold: 4200, heart: true, receipt: "Seen", friends: true },
  { n: 5, hold: 400, heart: true, receipt: "Seen", friends: true, out: true },
];
const FINAL = FRAMES.length - 2;

/** A looping example conversation that shows what a chat looks like. Decorative only. */
export function ChatDemo() {
  const still = useMediaQuery("(prefers-reduced-motion: reduce)");
  const [index, setIndex] = useState(0);
  const f = FRAMES[still ? FINAL : index];

  useEffect(() => {
    if (still) return;
    const t = setTimeout(() => setIndex((i) => (i + 1) % FRAMES.length), FRAMES[index].hold);
    return () => clearTimeout(t);
  }, [index, still]);

  return (
    <div
      role="img"
      aria-label="Example chat: two strangers say hi, react to messages and become friends"
      className="w-full max-w-sm rounded-[32px] border border-line-strong bg-surface/80 p-3 text-left shadow-2xl shadow-violet-950/40 backdrop-blur-xl"
    >
      <div className="flex items-center gap-3 rounded-[22px] border border-line bg-bg/50 px-3 py-2.5">
        <LogoMark className="size-9" />
        <div className="min-w-0 flex-1">
          <p className="text-sm font-semibold">Chatting with a stranger</p>
          <p className="text-xs text-muted">Example chat</p>
        </div>
      </div>

      <div
        className={`flex h-[326px] flex-col px-1.5 pt-3 transition-opacity duration-300 ${f.out ? "opacity-0" : ""}`}
      >
        {LINES.slice(0, f.n).map((line, i) => {
          const first = i === 0 || LINES[i - 1].me !== line.me;
          const hearted = i === 2 && f.heart;
          return (
            <div
              key={i}
              className={`flex transition-[margin] duration-200 ${line.me ? "justify-end" : "justify-start"} ${
                first ? "mt-2.5" : f.heart ? "mt-4" : "mt-0.5"
              }`}
            >
              <span
                className={`relative rounded-[18px] px-3.5 py-2 text-sm leading-snug ${
                  line.me
                    ? "rounded-br-md bg-linear-to-br from-violet-600 to-fuchsia-600 text-white [animation:msg-in-right_260ms_cubic-bezier(0.2,0.8,0.2,1)]"
                    : `rounded-bl-md bg-surface-2 text-fg [animation:msg-in-left_260ms_cubic-bezier(0.2,0.8,0.2,1)] ${first ? "" : "rounded-tl-md"}`
                }`}
              >
                {line.text}
                {hearted && (
                  <span className="absolute -right-2 -bottom-2.5 rounded-full border border-line-strong bg-surface px-1.5 py-0.5 text-xs leading-none [animation:pop_260ms_ease-out]">
                    ❤️
                  </span>
                )}
              </span>
            </div>
          );
        })}
        {f.receipt && (
          <p
            key={f.receipt + f.n}
            className={`mt-1 pr-1 text-right text-[11px] font-semibold [animation:fade-in_250ms_ease-out] ${
              f.receipt === "Seen" ? "text-accent-fg" : "text-subtle"
            }`}
          >
            {f.receipt}
          </p>
        )}
        {f.typing && (
          <p className="mt-3 flex items-center gap-2 px-1 text-xs text-muted [animation:fade-up_200ms_ease-out]">
            <span className="flex gap-1">
              {[0, 160, 320].map((d) => (
                <span
                  key={d}
                  className="size-1.5 rounded-full bg-muted [animation:typing-dot_1.2s_ease-in-out_infinite]"
                  style={{ animationDelay: `${d}ms` }}
                />
              ))}
            </span>
            Stranger is typing
          </p>
        )}
        {f.friends && (
          <p className="mx-auto mt-3 flex items-center gap-2 rounded-full border border-emerald-500/30 bg-emerald-500/10 px-4 py-1.5 text-xs font-semibold text-ok-fg [animation:pop_320ms_ease-out]">
            <span>🎉</span> You&apos;re friends now!
          </p>
        )}
      </div>
    </div>
  );
}
