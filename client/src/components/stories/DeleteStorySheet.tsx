"use client";

import { useState } from "react";
import { Sheet } from "@/components/Sheet";

/** Asks before a story is deleted. `onDelete` gives what went wrong, or null. */
export function DeleteStorySheet({ onClose, onDelete }: { onClose: () => void; onDelete: () => Promise<string | null> }) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet onClose={onClose} label="Delete story">
      {(close) => (
        <div className="text-fg">
          <h2 className="text-lg font-semibold">Delete this story?</h2>
          <p className="mt-1 text-sm text-muted">It&apos;s gone for everyone right away, and you can&apos;t get it back.</p>
          {error && (
            <p role="alert" className="mt-2 text-sm text-danger-fg">
              {error}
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
                setError(await onDelete());
                setBusy(false);
              }}
              className="rounded-2xl bg-rose-600 py-3 font-semibold text-white transition hover:bg-rose-500 disabled:opacity-40"
            >
              {busy ? "Deleting…" : "Delete"}
            </button>
          </div>
        </div>
      )}
    </Sheet>
  );
}
