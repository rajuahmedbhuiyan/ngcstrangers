"use client";

import { useRef, useState } from "react";
import { REACTIONS, failText, whoLabel, type ChatMessage } from "@/lib/chat";
import type { BarPlace } from "@/lib/reactionBar";
import { MessageText } from "./MessageText";
import { ReplyIcon, TrashIcon } from "./Icons";
import { PhotoInBubble } from "./Photo";

const SWIPE_TRIGGER = 56;

interface Props {
  msg: ChatMessage;
  /** false in the read-only saved-chat view */
  interactive?: boolean;
  active?: boolean;
  /** Where the reaction bar shows while `active`. */
  bar?: BarPlace;
  highlighted?: boolean;
  onOpenActions?: (id: string, el: HTMLElement) => void;
  onReact?: (id: string, emoji: string) => void;
  onReply?: (msg: ChatMessage) => void;
  /** Takes back one of my own messages. */
  onUnsend?: (msg: ChatMessage) => void;
  onJumpTo?: (id: string) => void;
  /** Tapping the quote of a story opens it. */
  onOpenStory?: (id: string) => void;
  /** What to call the other person in quotes (default "Stranger"). */
  theirName?: string;
  /** First bubble of a run from the same sender (rounder top corner on their side). */
  groupFirst?: boolean;
  /** Play the arrival animation (only for messages that arrive live). */
  animate?: boolean;
  /** Tapping a photo opens it full screen. */
  onOpenPhoto?: (msg: ChatMessage) => void;
}

function ReactionBadge({ reactions, mine, onClick }: { reactions: ChatMessage["reactions"]; mine: boolean; onClick?: () => void }) {
  const list = Object.values(reactions ?? {}).filter(Boolean) as string[];
  if (list.length === 0) return null;
  const same = list.length === 2 && list[0] === list[1];
  return (
    <button
      type="button"
      onClick={onClick}
      key={list.join("")}
      className={`absolute -bottom-3.5 ${mine ? "left-2" : "right-2"} flex items-center gap-0.5 rounded-full border-2 border-bg bg-surface-2 px-1.5 py-0.5 text-[13px] leading-none shadow-sm [animation:pop_260ms_ease-out]`}
    >
      {same ? (
        <>
          {list[0]}
          <span className="text-xs text-fg-2">2</span>
        </>
      ) : (
        list.join("")
      )}
    </button>
  );
}

export function MessageRow({
  msg,
  interactive = true,
  active = false,
  bar = "above",
  highlighted = false,
  onOpenActions,
  onReact,
  onReply,
  onUnsend,
  onJumpTo,
  onOpenStory,
  theirName,
  groupFirst = true,
  animate = false,
  onOpenPhoto,
}: Props) {
  const mine = msg.from === "me";
  const failed = msg.status === "failed";
  const hasReactions = Object.values(msg.reactions ?? {}).some(Boolean);
  const canAct = interactive && !msg.unsent && !msg.status?.match(/sending|failed/);

  const who = msg.replyTo && ((msg.replyTo.from === "stranger" && theirName) || whoLabel(msg.replyTo.from));
  const story = msg.replyTo?.story && {
    ...msg.replyTo.story,
    whose: msg.replyTo.from === "me" ? "📸 Your story" : `📸 ${who}'s story`,
  };

  // Swipe towards the middle to reply (touch devices): theirs to the right, mine to the left. `dx` is how far.
  const inward = mine ? -1 : 1;
  const [dx, setDx] = useState(0);
  const touch = useRef<{ x: number; y: number; locked: boolean | null } | null>(null);
  const bubbleRef = useRef<HTMLDivElement>(null);

  const open = () => {
    if (canAct && bubbleRef.current) onOpenActions?.(msg.id, bubbleRef.current);
  };

  return (
    <div
      id={`msg-${msg.id}`}
      className={`group flex items-center gap-2 ${mine ? "flex-row-reverse" : ""} ${hasReactions ? "mb-3.5" : ""} ${
        active ? "relative z-30" : ""
      }`}
      style={
        animate
          ? { animation: `${mine ? "msg-in-right" : "msg-in-left"} 220ms cubic-bezier(0.2, 0.8, 0.2, 1)` }
          : undefined
      }
    >
      <div
        className="relative max-w-[78%] sm:max-w-[65%]"
        style={dx ? { transform: `translateX(${dx * inward}px)` } : { transition: "transform 150ms" }}
        onTouchStart={(e) => {
          if (!canAct) return;
          touch.current = { x: e.touches[0].clientX, y: e.touches[0].clientY, locked: null };
        }}
        onTouchMove={(e) => {
          const t = touch.current;
          if (!t) return;
          const ddx = e.touches[0].clientX - t.x;
          const ddy = e.touches[0].clientY - t.y;
          if (t.locked === null && (Math.abs(ddx) > 8 || Math.abs(ddy) > 8)) t.locked = Math.abs(ddx) > Math.abs(ddy);
          if (t.locked) setDx(Math.max(0, Math.min(ddx * inward, 80)));
        }}
        onTouchEnd={() => {
          if (dx >= SWIPE_TRIGGER) onReply?.(msg);
          touch.current = null;
          setDx(0);
        }}
      >
        {dx > 0 && (
          <span
            className={`absolute top-1/2 ${mine ? "-right-9" : "-left-9"} flex size-7 -translate-y-1/2 items-center justify-center rounded-full bg-surface-2 text-accent-fg`}
            style={{ opacity: Math.min(dx / SWIPE_TRIGGER, 1) }}
          >
            <ReplyIcon className="size-4" />
          </span>
        )}

        {active && (
          <div
            className={`absolute z-40 flex items-center gap-0.5 rounded-full border border-line-strong bg-surface p-1.5 shadow-2xl shadow-black/50 [animation:bar-in_180ms_cubic-bezier(0.2,0.8,0.2,1)] ${
              bar === "above" ? "bottom-full mb-2" : bar === "below" ? "top-full mt-2" : ""
            } ${mine ? "right-0 origin-bottom-right" : "left-0 origin-bottom-left"}`}
            style={typeof bar === "number" ? { top: bar } : undefined}
          >
            {REACTIONS.map((emoji) => (
              <button
                key={emoji}
                type="button"
                onClick={() => onReact?.(msg.id, emoji)}
                className={`flex size-9 items-center justify-center rounded-full text-2xl sm:size-10 transition-transform duration-150 hover:scale-125 active:scale-95 ${
                  msg.reactions?.me === emoji ? "bg-fg/15" : ""
                }`}
              >
                {emoji}
              </button>
            ))}
            <span className="mx-1 h-7 w-px bg-fg/10" />
            <button
              type="button"
              onClick={() => onReply?.(msg)}
              aria-label="Reply"
              className="flex size-9 items-center justify-center rounded-full text-accent-fg transition hover:bg-fg/10 sm:size-10"
            >
              <ReplyIcon />
            </button>
            {mine && onUnsend && (
              <button
                type="button"
                onClick={() => onUnsend(msg)}
                aria-label="Unsend"
                title="Unsend"
                className="flex size-9 items-center justify-center rounded-full text-danger-fg transition hover:bg-fg/10 sm:size-10"
              >
                <TrashIcon />
              </button>
            )}
          </div>
        )}

        <div
          ref={bubbleRef}
          onClick={open}
          className={`rounded-[20px] ${msg.image ? "overflow-hidden" : "px-3.5 py-2"} text-[15px] leading-[1.45] break-words whitespace-pre-wrap transition-[box-shadow,opacity] duration-200 ${
            canAct ? "cursor-pointer select-none sm:select-text" : ""
          } ${
            msg.unsent
              ? `border border-line-strong text-muted italic ${mine ? "rounded-br-md" : "rounded-bl-md"}`
              : mine
                ? `rounded-br-md bg-linear-to-br from-violet-600 to-fuchsia-600 text-white shadow-sm shadow-violet-950/30 ${
                    groupFirst ? "" : "rounded-tr-md"
                  }`
                : `rounded-bl-md bg-surface-2 text-fg ${groupFirst ? "" : "rounded-tl-md"}`
          } ${msg.status === "sending" ? "opacity-70" : ""} ${failed ? "opacity-60 ring-1 ring-rose-400/70" : ""} ${
            active || highlighted ? "ring-2 ring-violet-300/80 ring-offset-2 ring-offset-bg" : ""
          }`}
        >
          {msg.replyTo && (
            <button
              type="button"
              onClick={(e) => {
                e.stopPropagation();
                if (story) onOpenStory?.(story.id);
                else if (msg.replyTo?.id) onJumpTo?.(msg.replyTo.id);
              }}
              aria-label={story ? `Open ${story.whose}` : undefined}
              className={`${msg.image ? "mx-auto mt-1.5 mb-1.5 w-[calc(100%-0.75rem)]" : "mt-0.5 mb-1.5 w-full"} flex min-w-24 items-center gap-2.5 rounded-xl border-l-[3px] px-3 py-1.5 text-left text-[13px] transition-opacity hover:opacity-90 ${
                mine ? "border-white/70 bg-white/15" : "border-violet-400 bg-fg/5"
              }`}
            >
              {story?.thumb && (
                // eslint-disable-next-line @next/next/no-img-element -- already tiny, straight from storage
                <img src={story.thumb} alt="" className="h-12 w-9 shrink-0 rounded-md object-cover" />
              )}
              <span className="min-w-0">
                <span className="block text-xs font-semibold opacity-90">{story ? story.whose : who}</span>
                <span className="line-clamp-2 opacity-85">{story ? "Tap to open" : msg.replyTo.text}</span>
              </span>
            </button>
          )}
          {msg.image ? (
            <PhotoInBubble msg={msg} onOpen={() => onOpenPhoto?.(msg)} />
          ) : (
            <MessageText text={msg.text} />
          )}
        </div>

        <ReactionBadge reactions={msg.reactions} mine={mine} onClick={interactive ? open : undefined} />
      </div>

      {canAct && (
        <div className="hidden items-center gap-1 opacity-0 transition group-hover:opacity-100 sm:flex">
          <button
            type="button"
            onClick={() => onReply?.(msg)}
            aria-label="Reply"
            className="flex size-8 items-center justify-center rounded-full bg-surface-2/80 text-muted hover:text-fg"
          >
            <ReplyIcon className="size-4" />
          </button>
        </div>
      )}
    </div>
  );
}

/** Under a message that wasn't delivered: why, and a way to get rid of it. Nobody else ever saw it, so it doesn't ask. */
export function NotSent({ reason, onDelete }: { reason?: string; onDelete: () => void }) {
  return (
    <p className="mt-1 pr-2 text-right text-xs font-medium text-danger-fg [animation:fade-in_200ms_ease-out]">
      {failText(reason)}
      <button
        type="button"
        onClick={onDelete}
        aria-label="Delete unsent message"
        className="relative ml-2 font-semibold underline underline-offset-2 before:absolute before:-inset-x-2 before:-inset-y-2.5 hover:opacity-80"
      >
        Delete
      </button>
    </p>
  );
}

export function TypingIndicator({ name = "Stranger" }: { name?: string }) {
  return (
    <div className="flex min-w-0 items-center gap-2.5 text-[13px] text-muted [animation:fade-up_200ms_ease-out]" role="status">
      <span className="flex items-center gap-1">
        {[0, 160, 320].map((d) => (
          <span
            key={d}
            className="size-1.5 rounded-full bg-muted [animation:typing-dot_1.2s_ease-in-out_infinite]"
            style={{ animationDelay: `${d}ms` }}
          />
        ))}
      </span>
      <span className="truncate">{name} is typing</span>
    </div>
  );
}

export function AwayNotice() {
  return (
    <div className="mt-2 flex justify-center py-1 [animation:fade-up_220ms_ease-out]" role="status">
      <p className="rounded-full border border-amber-400/15 bg-amber-500/10 px-4 py-2 text-sm text-warn-fg">
        Stranger&apos;s connection dropped. Waiting for them to come back…
      </p>
    </div>
  );
}

export function SystemNote({ children, tone = "muted" }: { children: React.ReactNode; tone?: "muted" | "alert" }) {
  return (
    <p
      className={`py-2.5 text-center text-[13px] [animation:fade-up_240ms_ease-out] ${
        tone === "alert" ? "font-medium text-danger-fg" : "text-muted"
      }`}
    >
      {children}
    </p>
  );
}
