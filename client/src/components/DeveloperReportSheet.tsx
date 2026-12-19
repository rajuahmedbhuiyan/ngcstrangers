"use client";

import { useState } from "react";
import { Sheet } from "@/components/Sheet";
import { getClientId } from "@/lib/clientId";
import { SERVER_URL } from "@/lib/config";

// The server checks the same.
const MIN = 10;
const MAX = 2000;

/** Answers what went wrong, or null when it was sent. */
async function send(message: string, contact: string): Promise<string | null> {
  try {
    const res = await fetch(`${SERVER_URL}/api/developer-reports`, {
      method: "POST",
      headers: { "x-client-id": getClientId(), "Content-Type": "application/json" },
      body: JSON.stringify({ message, contact }),
    });
    if (res.ok) return null;
    if (res.status === 400) return "That email or WhatsApp number doesn't look right. Check it, or leave it empty.";
    if (res.status === 429) return "That's a lot of reports. Try again later.";
  } catch {
    // Offline.
  }
  return "Couldn't send it. Check your connection and try again.";
}

/** A message to whoever makes this app: something broken, or an idea. */
export function DeveloperReportSheet({ onClose }: { onClose: () => void }) {
  const [text, setText] = useState("");
  const [contact, setContact] = useState("");
  const [busy, setBusy] = useState(false);
  const [sent, setSent] = useState(false);
  const [error, setError] = useState<string | null>(null);
  const message = text.trim();
  const missing = MIN - message.length;

  const submit = async () => {
    if (missing > 0 || busy) return;
    setBusy(true);
    const problem = await send(message, contact.trim());
    setBusy(false);
    setError(problem);
    setSent(!problem);
  };

  return (
    <Sheet onClose={onClose} label="Report to developer">
      {(close) =>
        sent ? (
          <div role="status" className="py-4 text-center">
            <p className="text-3xl">💜</p>
            <h2 className="mt-2 text-lg font-semibold">Thank you!</h2>
            <p className="mt-1 text-sm text-muted">Your message was sent to the developer.</p>
            <button
              type="button"
              onClick={close}
              className="mt-5 w-full rounded-2xl bg-surface-2 py-3 font-semibold hover:bg-surface-3"
            >
              Done
            </button>
          </div>
        ) : (
          <form
            onSubmit={(e) => {
              e.preventDefault();
              void submit();
            }}
          >
            <h2 className="text-lg font-semibold">Report to developer</h2>
            <p className="mt-1 text-sm text-muted">Something broken, or an idea? Tell us what happened.</p>
            <textarea
              value={text}
              onChange={(e) => setText(e.target.value)}
              maxLength={MAX}
              rows={5}
              placeholder="Write your message…"
              aria-label="Your message"
              className="mt-4 block w-full resize-none rounded-2xl border border-line-strong bg-surface-2/60 px-4 py-3 text-base outline-none placeholder:text-subtle focus:border-violet-500"
            />
            <p className="mt-1.5 text-[13px] text-muted">
              {missing > 0 ? `At least ${MIN} characters (${missing} more)` : `${message.length} / ${MAX}`}
            </p>
            <input
              value={contact}
              onChange={(e) => setContact(e.target.value)}
              maxLength={100}
              placeholder="Email or WhatsApp (optional)"
              aria-label="Email or WhatsApp number"
              autoComplete="off"
              className="mt-3 w-full rounded-2xl border border-line-strong bg-surface-2/60 px-4 py-3 text-base outline-none placeholder:text-subtle focus:border-violet-500"
            />
            <p className="mt-1.5 text-[13px] text-muted">
              Want a reply? Then you must leave your email or WhatsApp number. It&apos;s only used to answer you.
            </p>
            {error && (
              <p role="alert" className="mt-3 text-sm font-medium text-danger-fg">
                {error}
              </p>
            )}
            <div className="mt-4 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={close}
                className="rounded-2xl bg-surface-2 py-3 font-semibold hover:bg-surface-3"
              >
                Cancel
              </button>
              <button
                type="submit"
                disabled={missing > 0 || busy}
                className="rounded-2xl bg-linear-to-r from-violet-600 to-fuchsia-600 py-3 font-semibold text-white disabled:opacity-40"
              >
                {busy ? "Sending…" : "Send"}
              </button>
            </div>
          </form>
        )
      }
    </Sheet>
  );
}
