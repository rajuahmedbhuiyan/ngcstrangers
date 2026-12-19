"use client";

import { useState } from "react";
import { Sheet } from "@/components/Sheet";

/** Asks before one of my messages is taken back. `onUnsend` answers whether it worked. */
export function UnsendSheet({ onClose, onUnsend }: { onClose: () => void; onUnsend: () => Promise<boolean> }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  return (
    <Sheet onClose={onClose} label="Unsend message">
      {(close) => (
        <div className="text-fg">
          <h2 className="text-lg font-semibold">Unsend this message?</h2>
          <p className="mt-1 text-sm text-muted">You&apos;ll both see &ldquo;This message was unsent&rdquo; instead. They may have read it already.</p>
          {failed && (
            <p role="alert" className="mt-2 text-sm text-danger-fg">
              Couldn&apos;t unsend it. Try again.
            </p>
          )}
          <div className="mt-5 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={close}
              className="rounded-2xl bg-surface-2 py-3 font-semibold transition hover:bg-surface-3"
            >
              Cancel
            </button>
            <button
              type="button"
              disabled={busy}
              onClick={async () => {
                setBusy(true);
                setFailed(false);
                const ok = await onUnsend().catch(() => false);
                setBusy(false);
                if (ok) close();
                else setFailed(true);
              }}
              className="rounded-2xl bg-rose-600 py-3 font-semibold text-white transition hover:bg-rose-500 disabled:opacity-40"
            >
              {busy ? "Unsending…" : "Unsend"}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
