"use client";

import Link from "next/link";
import { useRouter } from "next/navigation";
import { use, useEffect, useState } from "react";
import { Loading } from "@/components/Loading";
import { Logo } from "@/components/Logo";
import { BackIcon, TrashIcon } from "@/components/chat/Icons";
import { MessageRow, SystemNote } from "@/components/chat/MessageRow";
import { deleteSavedChat, getSavedChat, type SavedChat } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useFriendNames } from "@/lib/friends";
import { BACK } from "@/lib/nav";

export function SavedChatView({ id: idPromise }: { id: Promise<string> }) {
  const id = use(idPromise);
  const router = useRouter();
  const [chat, setChat] = useState<SavedChat | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = useFriendNames();
  const friendName = chat?.friendId ? (names[chat.friendId] ?? "Friend") : undefined;

  useEffect(() => {
    getSavedChat(id)
      .then(setChat)
      .catch((e: Error) => setError(e.message));
  }, [id]);

  const remove = async () => {
    if (!confirm("Delete this saved chat?")) return;
    try {
      await deleteSavedChat(id);
      router.push("/saved", { transitionTypes: BACK });
    } catch {
      alert("Couldn't delete that chat. Try again.");
    }
  };

  return (
    <div className="mx-auto flex w-full max-w-3xl flex-1 flex-col px-4">
      <header className="sticky top-0 z-20 -mx-4 flex items-center justify-between bg-bg/85 px-4 py-3 backdrop-blur-xl sm:py-4">
        <Logo />
        <Link
          href="/saved"
          transitionTypes={BACK}
          className="group inline-flex h-11 items-center gap-1.5 rounded-2xl border border-line-strong bg-surface/60 pr-4 pl-3 text-sm font-semibold text-fg-2 transition duration-200 hover:border-violet-400/50 hover:bg-surface hover:text-fg active:scale-95"
        >
          <BackIcon className="size-4 transition-transform duration-200 group-hover:-translate-x-0.5" /> All saved
        </Link>
      </header>

      {error && <p className="py-10 text-center text-danger-fg">{error}</p>}
      {!error && !chat && <Loading />}
      {chat && (
        <main className="flex flex-col gap-2 pb-12 [animation:fade-up_300ms_ease-out]">
          <div className="mb-2 flex items-center justify-between">
            <p className="text-sm text-muted">Saved {formatDate(chat.updatedAt)}</p>
            <button
              onClick={remove}
              className="inline-flex items-center gap-1.5 rounded-xl px-3 py-2 text-sm text-muted transition hover:bg-red-500/10 hover:text-danger-fg active:scale-95"
            >
              <TrashIcon className="size-4" /> Delete
            </button>
          </div>
          <SystemNote>Chat with {friendName ?? "a stranger"}</SystemNote>
          {chat.messages.map((m, i) => (
            <MessageRow key={i} msg={{ id: String(i), ...m }} interactive={false} theirName={friendName} />
          ))}
        </main>
      )}
    </div>
  );
}
