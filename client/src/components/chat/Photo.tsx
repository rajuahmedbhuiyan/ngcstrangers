"use client";

import { useEffect } from "react";
import { createPortal } from "react-dom";
import { REACTIONS, type ChatMessage } from "@/lib/chat";
import { useChatImage } from "@/lib/image";
import { CloseIcon, ReplyIcon } from "./Icons";

/** Room a photo takes in a bubble, worked out from its size so nothing jumps when it loads. */
function boxFor({ w, h }: { w: number; h: number }) {
  const width = Math.round(Math.min(260, (320 * w) / h, w));
  return { width, aspectRatio: `${w} / ${h}` };
}

/** A photo inside a message bubble. Tap opens it full screen. */
export function PhotoInBubble({ msg, onOpen }: { msg: ChatMessage; onOpen?: () => void }) {
  const url = useChatImage(msg.id);
  if (!msg.image) return null;
  if (url === "gone") {
    return <p className="px-3.5 py-2 text-[15px] italic opacity-75">Photo no longer available</p>;
  }
  return (
    <button
      type="button"
      onClick={(e) => {
        e.stopPropagation();
        if (url) onOpen?.();
      }}
      aria-label="Open photo"
      className="block max-w-full overflow-hidden rounded-[inherit] bg-fg/10"
      style={boxFor(msg.image)}
    >
      {url ? (
        // eslint-disable-next-line @next/next/no-img-element -- a local object URL, nothing for next/image to do
        <img
          src={url}
          alt="Photo"
          draggable={false}
          className="size-full object-cover [animation:fade-in_200ms_ease-out]"
        />
      ) : (
        <span className="block size-full animate-pulse bg-fg/10" />
      )}
    </button>
  );
}

/** A photo full screen, with reactions and reply underneath. */
export function PhotoViewer({
  msg,
  onClose,
  onReact,
  onReply,
}: {
  msg: ChatMessage;
  onClose: () => void;
  onReact?: (id: string, emoji: string) => void;
  onReply?: (msg: ChatMessage) => void;
}) {
  const url = useChatImage(msg.id);

  useEffect(() => {
    const onKey = (e: KeyboardEvent) => {
      if (e.key !== "Escape") return;
      e.preventDefault();
      e.stopImmediatePropagation(); // don't let the page treat Esc as "skip"
      onClose();
    };
    window.addEventListener("keydown", onKey, true);
    return () => window.removeEventListener("keydown", onKey, true);
  }, [onClose]);

  return createPortal(
    <div
      role="dialog"
      aria-label="Photo"
      className="fixed inset-0 z-[60] flex flex-col bg-black/95 [animation:fade-in_160ms_ease-out]"
      onClick={onClose}
    >
      <div className="flex justify-end p-3" style={{ paddingTop: "max(0.75rem, env(safe-area-inset-top))" }}>
        <button
          type="button"
          onClick={onClose}
          aria-label="Close"
          className="flex size-11 items-center justify-center rounded-full bg-white/10 text-white hover:bg-white/20"
        >
          <CloseIcon className="size-5" />
        </button>
      </div>
      <div className="flex min-h-0 flex-1 items-center justify-center px-2">
        {url && url !== "gone" && (
          // eslint-disable-next-line @next/next/no-img-element -- a local object URL
          <img
            src={url}
            alt="Photo"
            onClick={(e) => e.stopPropagation()}
            className="max-h-full max-w-full object-contain [animation:pop_220ms_ease-out]"
          />
        )}
      </div>
      {(onReact || onReply) && (
        <div
          className="flex justify-center p-3"
          style={{ paddingBottom: "max(0.75rem, env(safe-area-inset-bottom))" }}
          onClick={(e) => e.stopPropagation()}
        >
          <div className="flex items-center gap-0.5 rounded-full bg-white/10 p-1.5">
            {onReact &&
              REACTIONS.map((emoji) => (
                <button
                  key={emoji}
                  type="button"
                  onClick={() => {
                    onReact(msg.id, emoji);
                    onClose();
                  }}
                  className={`flex size-10 items-center justify-center rounded-full text-2xl transition-transform hover:scale-125 active:scale-95 ${
                    msg.reactions?.me === emoji ? "bg-white/20" : ""
                  }`}
                >
                  {emoji}
                </button>
              ))}
            {onReply && (
              <>
                <span className="mx-1 h-7 w-px bg-white/15" />
                <button
                  type="button"
                  onClick={() => {
                    onReply(msg);
                    onClose();
                  }}
                  aria-label="Reply"
                  className="flex size-10 items-center justify-center rounded-full text-white hover:bg-white/15"
                >
                  <ReplyIcon />
                </button>
              </>
            )}
          </div>
        </div>
      )}
    </div>,
    document.body,
  );
}
