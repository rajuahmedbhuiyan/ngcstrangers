"use client";

import { useEffect, useState } from "react";
import { CopyIcon } from "@/components/chat/Icons";
import { Sheet } from "@/components/Sheet";
import { addByCode, getMyCode } from "@/lib/friends";

const PROBLEMS: Record<string, string> = {
  not_found: "Nobody has that ID. Check it and try again.",
  own_code: "That's your own ID. Give it to a friend, or type theirs here.",
  slow_down: "Too many tries. Wait a minute and try again.",
  too_many: "That's a lot of friend requests for one day. Try again tomorrow.",
};

/** My friend ID to give away, and a place to type someone else's. */
export function FriendId() {
  const [mine, setMine] = useState<string | null>(null);
  const [copied, setCopied] = useState(false);
  const [input, setInput] = useState("");
  const [busy, setBusy] = useState(false);
  const [result, setResult] = useState<{ text: string; bad: boolean } | null>(null);

  useEffect(() => {
    let here = true;
    getMyCode()
      .then((code) => here && setMine(code))
      .catch(() => here && setMine(""));
    return () => {
      here = false;
    };
  }, []);

  const copy = async () => {
    if (!mine) return;
    try {
      await navigator.clipboard.writeText(mine);
      setCopied(true);
      setTimeout(() => setCopied(false), 1500);
    } catch {
      // Clipboard blocked: it's on screen to copy by hand.
    }
  };

  const add = async () => {
    setBusy(true);
    setResult(null);
    try {
      const { friendId } = await addByCode(input);
      setResult({
        text: friendId
          ? "🎉 You're friends. They're in your friends list."
          : "✓ Request sent. You're friends once they accept.",
        bad: false,
      });
      setInput("");
    } catch (err) {
      const reason = err instanceof Error ? err.message : "";
      setResult({ text: PROBLEMS[reason] ?? "That didn't work. Check your connection and try again.", bad: true });
    } finally {
      setBusy(false);
    }
  };

  return (
    <>
      <div className="flex items-center gap-3 rounded-2xl bg-surface-2 p-3 pl-4">
        <span className="min-w-0 flex-1">
          <span className="block text-[13px] text-muted">Your friend ID</span>
          <code data-my-id className="block h-8 font-mono text-2xl font-bold tracking-[0.18em] select-text">
            {mine ?? "······"}
          </code>
          {mine === "" && <span className="text-sm text-danger-fg">Couldn&apos;t load it. Open this again.</span>}
        </span>
        <button
          type="button"
          onClick={copy}
          disabled={!mine}
          className="flex shrink-0 items-center gap-1.5 rounded-xl bg-surface px-3 py-2.5 text-sm font-semibold transition hover:bg-surface-3 active:scale-95 disabled:opacity-50"
        >
          <CopyIcon className="size-4" /> {copied ? "Copied" : "Copy"}
        </button>
      </div>
      <form
        className="mt-3 flex gap-2"
        onSubmit={(e) => {
          e.preventDefault();
          if (input.trim() && !busy) void add();
        }}
      >
        <input
          value={input}
          onChange={(e) => setInput(e.target.value)}
          maxLength={12}
          placeholder="Your friend's ID"
          aria-label="Your friend's ID"
          autoComplete="off"
          autoCapitalize="characters"
          spellCheck={false}
          className="min-w-0 flex-1 rounded-2xl border border-line-strong bg-surface-2/50 px-4 py-3 font-mono text-base uppercase outline-none placeholder:font-sans placeholder:normal-case placeholder:text-subtle focus:border-violet-500"
        />
        <button
          type="submit"
          disabled={!input.trim() || busy}
          className="shrink-0 rounded-2xl bg-linear-to-r from-violet-600 to-fuchsia-600 px-5 font-semibold text-white transition active:scale-95 disabled:opacity-40"
        >
          {busy ? "Adding…" : "Add"}
        </button>
      </form>
      {result && (
        <p role="status" className={`mt-2.5 text-sm font-medium ${result.bad ? "text-danger-fg" : "text-ok-fg"}`}>
          {result.text}
        </p>
      )}
    </>
  );
}

export function FriendIdSheet({ onClose }: { onClose: () => void }) {
  return (
    <Sheet onClose={onClose} label="Add friend by ID">
      <h2 className="text-lg font-semibold">Add friend by ID</h2>
      <p className="mt-1 mb-4 text-sm text-muted">
        Give a friend your ID, or type theirs. It can only be used to send a friend request.
      </p>
      <FriendId />
    </Sheet>
  );
}
