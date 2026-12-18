"use client";

import { useRef } from "react";
import { whoLabel, type Quote } from "@/lib/chat";
import { useTypeToFocus } from "@/lib/useTypeToFocus";
import { CloseIcon, ImageIcon, SendIcon } from "./Icons";
import { TypingIndicator } from "./MessageRow";

const IOS =
  typeof navigator !== "undefined" &&
  (/iP(hone|ad|od)/.test(navigator.userAgent) ||
    (/Macintosh/.test(navigator.userAgent) && navigator.maxTouchPoints > 1));

/** Phones and tablets. Some Android phones don't report a coarse pointer, so the name counts too. */
const onTouchDevice = () =>
  IOS || /Android/.test(navigator.userAgent) || matchMedia("(pointer: coarse)").matches;

interface Props {
  ref?: React.Ref<HTMLTextAreaElement>;
  draft: string;
  onDraftChange: (v: string) => void;
  onSend: () => void;
  enabled: boolean;
  placeholder: string;
  replyTo: Quote | null;
  onCancelReply: () => void;
  /** What to call the other person in the reply preview (default "Stranger"). */
  theirName?: string;
  /** Tapping the reply preview shows the original message. */
  onShowReply?: (id: string) => void;
  /** Who is typing right now, shown just above the input. */
  typingName?: string | null;
  /** Omit for a composer without the Skip/Next button (friend chats). */
  skipLabel?: string;
  skipTone?: "default" | "danger" | "primary";
  onSkip?: () => void;
  /** Shows a photo button; gets the picked file. */
  onPickImage?: (file: File) => void;
}

export function Composer({
  ref,
  draft,
  onDraftChange,
  onSend,
  enabled,
  placeholder,
  replyTo,
  onCancelReply,
  theirName,
  onShowReply,
  typingName,
  skipLabel,
  skipTone,
  onSkip,
  onPickImage,
}: Props) {
  const formRef = useRef<HTMLFormElement>(null);
  const tapStart = useRef<{ x: number; y: number } | null>(null);
  const fileRef = useRef<HTMLInputElement>(null);
  useTypeToFocus(formRef, enabled);

  const skipClass =
    skipTone === "danger"
      ? "bg-rose-600 text-white hover:bg-rose-500"
      : skipTone === "primary"
        ? "bg-fg text-bg hover:opacity-90"
        : "bg-surface-2 text-fg hover:bg-surface-3";

  return (
    <footer className="px-3 pb-3 sm:px-4" style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}>
      <div className="mx-auto w-full max-w-3xl">
        {/* Fixed height, so messages don't jump when typing starts and stops */}
        <div className="flex h-7 items-center px-5">{typingName && <TypingIndicator name={typingName} />}</div>
        {replyTo && (
          <div className="mb-2 flex items-center gap-1 rounded-3xl border border-line bg-surface/90 p-1.5 pr-3 [animation:fade-up_180ms_ease-out]">
            <button
              type="button"
              onClick={() => replyTo.id && onShowReply?.(replyTo.id)}
              title="Show message"
              className="min-w-0 flex-1 rounded-[18px] px-2.5 py-1 text-left transition-colors hover:bg-fg/5 active:bg-fg/10"
            >
              <span className="block border-l-[3px] border-violet-400 pl-3">
                <span className="block truncate text-xs font-semibold text-accent-fg">
                  Replying to {(replyTo.from === "stranger" && theirName) || whoLabel(replyTo.from)}
                </span>
                <span className="block truncate text-sm text-fg-2">{replyTo.text}</span>
              </span>
            </button>
            <button
              type="button"
              onClick={onCancelReply}
              aria-label="Cancel reply"
              className="flex size-8 shrink-0 items-center justify-center rounded-full text-muted hover:bg-fg/5 hover:text-fg"
            >
              <CloseIcon />
            </button>
          </div>
        )}

        <form
          ref={formRef}
          onSubmit={(e) => {
            e.preventDefault();
            onSend();
          }}
          className="flex items-end gap-2 rounded-[30px] border border-line-strong bg-surface/90 p-1.5 shadow-lg shadow-black/30 backdrop-blur"
        >
          {skipLabel && onSkip && (
            <button
              type="button"
              onClick={onSkip}
              title="Esc"
              className={`h-12 shrink-0 rounded-full px-4 font-semibold sm:px-5 transition ${skipClass}`}
            >
              {skipLabel}
            </button>
          )}
          {/* Only while a photo can actually be sent: on a small phone every pixel of this bar counts. */}
          {onPickImage && enabled && (
            <>
              <button
                type="button"
                onClick={() => fileRef.current?.click()}
                aria-label="Send a photo"
                title="Send a photo"
                className="flex size-12 shrink-0 items-center justify-center rounded-full text-muted transition hover:bg-fg/5 hover:text-fg max-sm:-mr-1.5 max-sm:w-10"
              >
                <ImageIcon className="size-6" />
              </button>
              <input
                ref={fileRef}
                type="file"
                accept="image/*"
                hidden
                onChange={(e) => {
                  const file = e.target.files?.[0];
                  e.target.value = ""; // picking the same photo again still counts
                  if (file) onPickImage(file);
                }}
              />
            </>
          )}
          <div className="relative grid min-w-0 flex-1 grid-cols-[minmax(0,1fr)]">
            {/* Same text in the same place, unseen: makes the box grow with its lines in browsers without field-sizing. */}
            <div
              aria-hidden
              className="pointer-events-none invisible col-start-1 row-start-1 max-h-32 overflow-hidden px-3 py-3 text-[15px] wrap-break-word whitespace-pre-wrap max-sm:px-2 pointer-coarse:text-base"
            >
              {draft + "\u200b"}
            </div>
            <textarea
              ref={ref}
              // iPhone: a plain tap makes Safari slide the whole page up for the keyboard, and back again a moment
              // later. Focusing without scrolling avoids that: the page just resizes above the keyboard (see
              // useFollowViewport), and the header stays where it is. Only for the tap that opens the keyboard.
              onTouchStart={(e) => {
                const t = e.touches[0];
                tapStart.current = { x: t.clientX, y: t.clientY };
              }}
              onTouchEnd={(e) => {
                const el = e.currentTarget;
                const start = tapStart.current;
                const t = e.changedTouches[0];
                tapStart.current = null;
                if (!IOS || !start || !enabled || document.activeElement === el) return;
                if (Math.abs(t.clientX - start.x) > 10 || Math.abs(t.clientY - start.y) > 10) return; // a swipe
                e.preventDefault(); // no native focus (that's the one that scrolls)
                el.focus({ preventScroll: true });
              }}
              value={draft}
              onChange={(e) => onDraftChange(e.target.value)}
              onKeyDown={(e) => {
                // While a Bangla keyboard is still composing a word, Enter confirms the word (229 is Safari's signal).
                if (e.nativeEvent.isComposing || e.keyCode === 229) return;
                if (e.key !== "Enter" || e.shiftKey) return;
                // Phone keyboards have no Shift+Enter: there Enter starts a new line, and the Send button sends.
                if (!e.ctrlKey && !e.metaKey && onTouchDevice()) return;
                e.preventDefault();
                onSend();
              }}
              enterKeyHint="enter"
              rows={1}
              maxLength={1000}
              disabled={!enabled}
              aria-label={placeholder}
              className={`col-start-1 row-start-1 max-h-32 min-h-12 w-full min-w-0 resize-none [field-sizing:content] bg-transparent px-3 py-3 text-[15px] text-fg outline-none max-sm:px-2 disabled:cursor-not-allowed disabled:opacity-60 ${
                draft ? "" : "overflow-hidden"
              }`}
            />
            {/* Our own placeholder: on iPhone the box can stay scrolled after a message is sent, which cuts off a native one. */}
            {!draft && (
              <span
                aria-hidden
                className={`pointer-events-none absolute inset-x-0 top-0 h-12 truncate px-3 text-[15px] leading-12 text-subtle max-sm:px-2 pointer-coarse:text-base pointer-coarse:leading-12 ${
                  enabled ? "" : "opacity-60"
                }`}
              >
                {placeholder}
              </span>
            )}
          </div>
          <button
            type="submit"
            // Tapping Send keeps the keyboard open (no blur), like a messaging app: no close-and-reopen jump.
            onMouseDown={(e) => e.preventDefault()}
            disabled={!enabled || !draft.trim()}
            aria-label="Send"
            className="flex size-12 shrink-0 items-center justify-center rounded-full bg-linear-to-br from-violet-600 to-fuchsia-600 text-white transition hover:brightness-110 disabled:opacity-35"
          >
            <SendIcon />
          </button>
        </form>
      </div>
    </footer>
  );
}
