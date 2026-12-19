"use client";

import { useEffect, useRef, useState } from "react";
import { SendIcon } from "@/components/chat/Icons";
import { REACTIONS, failText } from "@/lib/chat";
import { replyToStory } from "@/lib/stories";

const FLOATING_MAX = 24;

/** Lets an emoji float up over the story and fade. Straight to the browser, so many at once stay smooth. */
export function floatEmoji(layer: HTMLElement | null, emoji: string) {
  if (!layer || layer.childElementCount >= FLOATING_MAX) return;
  const el = document.createElement("span");
  el.textContent = emoji;
  el.className = "absolute bottom-28 text-4xl will-change-transform";
  el.style.left = `${12 + Math.random() * 66}%`;
  layer.append(el);
  const still = matchMedia("(prefers-reduced-motion: reduce)").matches;
  const up = layer.offsetHeight * (0.35 + Math.random() * 0.2);
  const side = (Math.random() - 0.5) * 70;
  const at = (x: number, y: number, size: number) => `translate3d(${x}px, ${y}px, 0) scale(${size})`;
  el.animate(
    still
      ? [{ opacity: 1 }, { opacity: 0 }]
      : [
          { transform: at(0, 0, 0.4), opacity: 0 },
          { transform: at(side * 0.4, -up * 0.2, 1.25), opacity: 1, offset: 0.15 },
          { transform: at(-side * 0.5, -up * 0.6, 1), opacity: 1, offset: 0.6 },
          { transform: at(side, -up, 0.9), opacity: 0 },
        ],
    { duration: still ? 900 : 1700 + Math.random() * 500, easing: "ease-out" },
  ).onfinish = () => el.remove();
}

/** Under someone else's story: the reactions, and for friends a place to write back. */
export function StoryActions({
  storyId,
  name,
  friendId,
  reaction,
  onReact,
  onTyping,
}: {
  storyId: string;
  name: string;
  /** Only friends can reply; the answer goes into the friend chat. */
  friendId: string | null;
  /** The one I chose. */
  reaction: string | null;
  onReact: (emoji: string) => void;
  onTyping: (typing: boolean) => void;
}) {
  const [text, setText] = useState("");
  const [note, setNote] = useState<{ text: string; bad: boolean } | null>(null);
  const [sending, setSending] = useState(false);
  const input = useRef<HTMLInputElement>(null);

  useEffect(() => {
    if (!note) return;
    const t = setTimeout(() => setNote(null), note.bad ? 5000 : 2000);
    return () => clearTimeout(t);
  }, [note]);

  const send = async () => {
    const message = text.trim();
    if (!message || !friendId || sending) return;
    setSending(true);
    const problem = await replyToStory(friendId, storyId, message);
    setSending(false);
    if (problem) return setNote({ text: failText(problem), bad: true });
    setText("");
    setNote({ text: `Sent to your chat with ${name}`, bad: false });
    input.current?.blur();
  };

  return (
    <div className="flex w-full max-w-sm flex-col items-center gap-3">
      {note && (
        <p role="status" className={`rounded-full bg-black/70 px-4 py-2 text-sm ${note.bad ? "text-rose-300" : ""}`}>
          {note.text}
        </p>
      )}
      <div
        className={`pointer-events-auto flex flex-col gap-1.5 rounded-[30px] border border-white/15 bg-neutral-900/75 p-1.5 shadow-lg shadow-black/30 ${
          friendId ? "w-full" : ""
        }`}
      >
        <div role="group" aria-label="React" className="flex justify-between gap-1">
          {REACTIONS.map((emoji) => (
            <button
              key={emoji}
              type="button"
              // Keeps the keyboard open while writing a reply.
              onMouseDown={(e) => e.preventDefault()}
              onClick={() => onReact(emoji)}
              aria-pressed={reaction === emoji}
              aria-label={`React ${emoji}`}
              className={`flex size-11 items-center justify-center rounded-full text-[26px] transition duration-150 hover:bg-white/10 active:scale-125 ${
                reaction === emoji ? "bg-white/25" : ""
              }`}
            >
              {emoji}
            </button>
          ))}
        </div>
        {friendId && (
          <form
            className="flex h-12 items-center rounded-full bg-white/12 pr-1 transition-colors focus-within:bg-white/20"
            onSubmit={(e) => {
              e.preventDefault();
              void send();
            }}
          >
            <input
              ref={input}
              value={text}
              onChange={(e) => setText(e.target.value)}
              onFocus={() => onTyping(true)}
              onBlur={() => onTyping(false)}
              maxLength={1000}
              placeholder={`Reply to ${name}…`}
              aria-label={`Reply to ${name}`}
              enterKeyHint="send"
              autoComplete="off"
              className="h-full min-w-0 flex-1 bg-transparent pr-2 pl-4 text-base text-ellipsis text-white outline-none select-text placeholder:text-white/65"
            />
            <button
              type="submit"
              disabled={sending || !text.trim()}
              onMouseDown={(e) => e.preventDefault()}
              aria-label="Send reply"
              className="flex size-10 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-violet-600 to-fuchsia-600 text-white transition duration-200 active:scale-90 disabled:scale-90 disabled:bg-none disabled:text-white/45"
            >
              <SendIcon />
            </button>
          </form>
        )}
      </div>
    </div>
  );
}
