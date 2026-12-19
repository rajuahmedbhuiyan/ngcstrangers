"use client";

import { useState } from "react";
import { Sheet } from "@/components/Sheet";

const REASONS = [
  { id: "spam", label: "Spam or scam" },
  { id: "harassment", label: "Harassment or bullying" },
  { id: "sexual", label: "Sexual content" },
  { id: "hate", label: "Hate speech" },
  { id: "underage", label: "Seems underage" },
  { id: "other", label: "Something else" },
];

export function ReportSheet({
  onClose,
  onSubmit,
  title = "Report stranger",
  note = "This ends the chat and you won't be matched with them again. Recent messages are included so we can review.",
}: {
  title?: string;
  note?: string;
  onClose: () => void;
  onSubmit: (reason: string, details: string) => Promise<string | null>;
}) {
  const [reason, setReason] = useState<string | null>(null);
  const [details, setDetails] = useState("");
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);

  const submit = async () => {
    if (!reason || busy) return;
    setBusy(true);
    setError(await onSubmit(reason, details));
    setBusy(false);
  };

  return (
    <Sheet onClose={onClose} label={title}>
      {(close) => (
        <>
          <h2 className="text-lg font-semibold">{title}</h2>
          <p className="mt-1 text-sm text-muted">{note}</p>
          <div className="mt-4 flex flex-col gap-1.5">
            {REASONS.map((r) => (
              <label
                key={r.id}
                className={`flex cursor-pointer items-center gap-3 rounded-2xl border px-4 py-3 text-[15px] transition ${
                  reason === r.id ? "border-rose-500/60 bg-rose-500/10" : "border-line-strong hover:bg-fg/5"
                }`}
              >
                <input
                  type="radio"
                  name="reason"
                  value={r.id}
                  checked={reason === r.id}
                  onChange={() => setReason(r.id)}
                  className="size-4 accent-rose-500"
                />
                {r.label}
              </label>
            ))}
          </div>
          <textarea
            value={details}
            onChange={(e) => setDetails(e.target.value)}
            maxLength={500}
            rows={2}
            placeholder="Add details (optional)"
            className="mt-3 w-full resize-none rounded-2xl border border-line-strong bg-surface-2/60 px-4 py-3 text-[15px] outline-none placeholder:text-subtle focus:border-violet-500"
          />
          {error && <p className="mt-2 text-sm text-danger-fg">{error}</p>}
          <div className="mt-4 grid grid-cols-2 gap-2">
            <button
              type="button"
              onClick={close}
              className="rounded-2xl bg-surface-2 py-3 font-semibold transition hover:bg-surface-3"
            >
              Cancel
            </button>
            <button
              type="button"
              onClick={submit}
              disabled={!reason || busy}
              className="rounded-2xl bg-rose-600 py-3 font-semibold text-white transition hover:bg-rose-500 disabled:opacity-40"
            >
              {busy ? "Sending…" : "Send report"}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}

export function BlockSheet({
  onClose,
  onConfirm,
  who = "this stranger",
  note = "This ends the chat and you won't be matched with them again. They won't be told they were blocked.",
}: {
  who?: string;
  note?: string;
  onClose: () => void;
  onConfirm: () => Promise<string | null>;
}) {
  const [busy, setBusy] = useState(false);
  const [error, setError] = useState<string | null>(null);
  return (
    <Sheet onClose={onClose} label={`Block ${who}`}>
      {(close) => (
        <>
          <h2 className="text-lg font-semibold">Block {who}?</h2>
          <p className="mt-1 text-sm text-muted">{note}</p>
          {error && <p className="mt-2 text-sm text-danger-fg">{error}</p>}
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
                setError(await onConfirm());
                setBusy(false);
              }}
              className="rounded-2xl bg-rose-600 py-3 font-semibold text-white transition hover:bg-rose-500 disabled:opacity-40"
            >
              {busy ? "Blocking…" : "Block"}
            </button>
          </div>
        </>
      )}
    </Sheet>
  );
}
