"use client";

import Link from "next/link";
import { useEffect, useState } from "react";
import { Loading } from "@/components/Loading";
import { ChatPlusIcon, TrashIcon } from "@/components/chat/Icons";
import { Logo } from "@/components/Logo";
import { PageTransition } from "@/components/PageTransition";
import { deleteSavedChat, listSavedChats, type SavedChatSummary } from "@/lib/api";
import { formatDate } from "@/lib/format";
import { useFriendNames } from "@/lib/friends";
import { FORWARD } from "@/lib/nav";

export default function SavedChatsPage() {
  const [chats, setChats] = useState<SavedChatSummary[] | null>(null);
  const [error, setError] = useState<string | null>(null);
  const names = useFriendNames();
  const whoIn = (c: SavedChatSummary) => (c.friendId ? (names[c.friendId] ?? "Friend") : "Stranger");

  useEffect(() => {
    listSavedChats()
      .then(setChats)
      .catch(() => setError("Couldn't load your saved chats. Is the server running?"));
  }, []);

  const remove = async (id: string) => {
    if (!confirm("Delete this saved chat?")) return;
    try {
      await deleteSavedChat(id);
      setChats((prev) => prev?.filter((c) => c.id !== id) ?? null);
    } catch {
      alert("Couldn't delete that chat. Try again.");
    }
  };

  return (
    <PageTransition>
      <div className="page mx-auto flex w-full max-w-3xl flex-1 flex-col px-5">
        <header className="sticky top-0 z-20 -mx-5 flex items-center justify-between bg-bg/85 px-5 py-3 backdrop-blur-xl sm:py-4">
          <Logo />
          <Link
            href="/chat"
            transitionTypes={FORWARD}
            className="group inline-flex h-11 shrink-0 items-center gap-2 rounded-2xl whitespace-nowrap bg-linear-to-r from-violet-600 to-fuchsia-600 pr-5 pl-4 text-[15px] font-semibold text-white shadow-lg shadow-violet-900/30 transition duration-200 hover:-translate-y-0.5 hover:shadow-violet-700/40 hover:brightness-110 active:translate-y-0 active:scale-95"
          >
            <ChatPlusIcon className="size-5 transition-transform duration-300 group-hover:rotate-12" /> New chat
          </Link>
        </header>

        <main className="flex-1 pb-12">
          <h1 className="text-2xl font-bold">Saved chats</h1>
          <p className="mt-1 text-sm text-muted">Saved chats are linked to this browser only.</p>

          <div className="mt-6 flex flex-col gap-3">
            {error && <p className="text-danger-fg">{error}</p>}
            {!error && chats === null && <Loading />}
            {chats?.length === 0 && (
              <div className="rounded-2xl border border-line bg-fg/3 p-8 text-center">
                <p className="text-fg-2">No saved chats yet.</p>
                <p className="mt-1 text-sm text-subtle">
                  Hit &ldquo;Save chat&rdquo; during a conversation to keep it here.
                </p>
                <Link
                  href="/chat"
                  transitionTypes={FORWARD}
                  className="mt-5 inline-block rounded-full bg-linear-to-r from-violet-600 to-fuchsia-600 px-6 py-3 font-semibold text-white transition hover:brightness-110 active:scale-95"
                >
                  Find a stranger
                </Link>
              </div>
            )}
            {chats?.map((c, i) => (
              <div
                key={c.id}
                style={{ animationDelay: `${Math.min(i, 8) * 45}ms` }}
                className="flex items-center gap-3 rounded-2xl border border-line bg-fg/3 p-4 transition [animation:fade-up_320ms_ease-out_backwards] hover:border-violet-500/40 hover:bg-fg/5"
              >
                <Link href={`/saved/${c.id}`} transitionTypes={FORWARD} className="min-w-0 flex-1">
                  <p className="truncate text-sm text-muted">
                    {c.friendId && <span className="font-semibold text-fg-2">{whoIn(c)} · </span>}
                    {formatDate(c.createdAt)} · {c.messageCount} message{c.messageCount === 1 ? "" : "s"}
                  </p>
                  <p className="mt-1 truncate text-fg">
                    {c.lastMessage ? (
                      <>
                        <span className="text-subtle">{c.lastMessage.from === "me" ? "You: " : `${whoIn(c)}: `}</span>
                        {c.lastMessage.text}
                      </>
                    ) : (
                      <span className="text-subtle">Empty chat</span>
                    )}
                  </p>
                </Link>
                <button
                  onClick={() => remove(c.id)}
                  aria-label="Delete saved chat"
                  title="Delete"
                  className="flex size-10 shrink-0 items-center justify-center rounded-xl text-muted transition hover:bg-red-500/10 hover:text-danger-fg active:scale-90"
                >
                  <TrashIcon />
                </button>
              </div>
            ))}
          </div>
        </main>
      </div>
    </PageTransition>
  );
}
