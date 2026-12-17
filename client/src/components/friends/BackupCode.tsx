"use client";

import { useState } from "react";
import { CopyIcon, LockIcon, NextIcon } from "@/components/chat/Icons";
import { getBackupCode, getClientId, parseBackupCode, switchIdentity } from "@/lib/clientId";
import { identitySummary } from "@/lib/friends";

/** Your anonymous id as a code: restores friends, saved chats and blocks on another browser. */
export function BackupCode() {
  const [code, setCode] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [input, setInput] = useState("");
  const [status, setStatus] = useState<{ tone: "error" | "info"; text: string } | null>(null);
  const [pending, setPending] = useState<{ id: string; friends: number; savedChats: number } | null>(null);
  const [busy, setBusy] = useState(false);

  const copy = async () => {
    if (!code) return;
    try {
      await navigator.clipboard.writeText(code);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // clipboard blocked: the code is visible to copy by hand
    }
  };

  const check = async () => {
    const id = parseBackupCode(input);
    if (!id) return setStatus({ tone: "error", text: "That code doesn't look right. It has 32 letters and numbers." });
    if (id === getClientId()) return setStatus({ tone: "info", text: "That's already this browser's code." });
    setBusy(true);
    setStatus(null);
    try {
      const summary = await identitySummary(id);
      setPending({ id, ...summary });
    } catch {
      setStatus({ tone: "error", text: "Couldn't check the code. Try again." });
    } finally {
      setBusy(false);
    }
  };

  return (
    <details className="smooth-details group rounded-3xl border border-line-strong">
      <summary className="flex list-none items-center gap-3 rounded-3xl p-3.5 transition-colors hover:bg-fg/5 [&::-webkit-details-marker]:hidden">
        <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-accent-fg">
          <LockIcon />
        </span>
        <span className="min-w-0 flex-1">
          <span className="block font-semibold">Backup code</span>
          <span className="block text-sm text-muted">Get your friends back on any device</span>
        </span>
        <NextIcon className="size-4 text-muted transition-transform duration-200 group-open:rotate-90" />
      </summary>

      <div className="px-3.5 pt-1 pb-3.5">
        {code ? (
          <div className="flex items-center gap-2 rounded-2xl bg-surface-2 p-2 pl-4">
            <code className="flex-1 font-mono text-sm break-all text-fg">{code}</code>
            <button
              type="button"
              onClick={copy}
              className="flex shrink-0 items-center gap-1.5 rounded-xl bg-surface px-3 py-2 text-sm font-semibold hover:bg-surface-3"
            >
              <CopyIcon className="size-4" /> {copied ? "Copied" : "Copy"}
            </button>
          </div>
        ) : (
          <button
            type="button"
            onClick={() => setCode(getBackupCode())}
            className="w-full rounded-2xl bg-surface-2 py-3 font-semibold transition hover:bg-surface-3 active:scale-[0.99]"
          >
            Show my code
          </button>
        )}
        <p className="mt-2 text-center text-sm text-danger-fg">Keep it private. It opens your chats and friends.</p>

        {pending ? (
          <div className="mt-3 rounded-2xl bg-surface-2 p-4 text-sm">
            <p>
              Found <b>{pending.friends}</b> friend{pending.friends === 1 ? "" : "s"} and <b>{pending.savedChats}</b>{" "}
              saved chat{pending.savedChats === 1 ? "" : "s"}.
            </p>
            <p className="mt-1 text-muted">This replaces your current friends here. Save your own code first.</p>
            <div className="mt-3 grid grid-cols-2 gap-2">
              <button
                type="button"
                onClick={() => setPending(null)}
                className="rounded-xl bg-surface py-2.5 font-semibold hover:bg-surface-3"
              >
                Cancel
              </button>
              <button
                type="button"
                onClick={() => {
                  switchIdentity(pending.id);
                  window.location.reload();
                }}
                className="rounded-xl bg-linear-to-r from-violet-600 to-fuchsia-600 py-2.5 font-semibold text-white"
              >
                Switch
              </button>
            </div>
          </div>
        ) : (
          <form
            className="mt-3 flex gap-2"
            onSubmit={(e) => {
              e.preventDefault();
              check();
            }}
          >
            <input
              value={input}
              onChange={(e) => setInput(e.target.value)}
              placeholder="Have a code? Paste it"
              aria-label="Backup code"
              autoComplete="off"
              spellCheck={false}
              className="min-w-0 flex-1 rounded-2xl border border-line-strong bg-surface-2/50 px-4 py-2.5 font-mono text-sm uppercase outline-none placeholder:font-sans placeholder:normal-case placeholder:text-subtle focus:border-violet-500"
            />
            <button
              type="submit"
              disabled={!input.trim() || busy}
              className="shrink-0 rounded-2xl bg-linear-to-r from-violet-600 to-fuchsia-600 px-4 font-semibold text-white disabled:opacity-40"
            >
              {busy ? "Checking…" : "Use code"}
            </button>
          </form>
        )}
        {status && (
          <p className={`mt-2 text-sm ${status.tone === "error" ? "text-danger-fg" : "text-muted"}`}>{status.text}</p>
        )}
      </div>
    </details>
  );
}
