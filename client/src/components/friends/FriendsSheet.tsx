"use client";

import { useRouter } from "next/navigation";
import { useCallback, useEffect, useState } from "react";
import { CloseIcon, NextIcon, PeopleIcon, PersonPlusIcon } from "@/components/chat/Icons";
import { Sheet } from "@/components/Sheet";
import {
  type FriendRequest,
  type FriendSummary,
  answerRequest,
  friendName,
  loadAhead,
  nameFriendIfUnnamed,
  useFriendNames,
  useFriends,
} from "@/lib/friends";
import { navOptions } from "@/lib/nav";
import { genderLabel } from "@/lib/profile";
import { FriendAvatar } from "./Avatar";
import { BackupCode } from "./BackupCode";
import { FriendId } from "./FriendId";
import { UnreadBadge } from "./UnreadBadge";

/** The friends on top are the ones most likely opened: their chats load as soon as the list is here. */
const LOAD_AHEAD = 6;

/** Stand-in row while friends load, laid out like a real one. */
function FriendSkeleton() {
  return (
    <div
      role="status"
      aria-label="Loading your friends"
      className="-mx-2 flex animate-pulse items-center gap-3 px-2 py-2.5"
    >
      <span className="size-10 shrink-0 rounded-full bg-fg/10" />
      <span className="min-w-0 flex-1">
        <span className="flex h-6 items-center">
          <span className="h-3.5 w-28 rounded-full bg-fg/10" />
        </span>
        <span className="flex h-5 items-center">
          <span className="h-3 w-3/5 rounded-full bg-fg/7" />
        </span>
      </span>
    </div>
  );
}

/** Someone who tapped "Add friend" on my story, or used my friend ID. */
function RequestRow({ request: r, onDone }: { request: FriendRequest; onDone: () => void }) {
  const [busy, setBusy] = useState(false);
  const [failed, setFailed] = useState(false);
  const name = r.name || "A stranger";
  const answer = async (a: "accept" | "decline") => {
    setBusy(true);
    setFailed(false);
    try {
      const { friendId } = await answerRequest(r.id, a);
      if (friendId && r.name) nameFriendIfUnnamed(friendId, r.name);
      onDone();
    } catch {
      setFailed(true);
      setBusy(false);
    }
  };
  return (
    <li className="flex items-center gap-3 py-2">
      {r.photo ? (
        // eslint-disable-next-line @next/next/no-img-element -- already small, straight from storage
        <img src={r.photo} alt="" className="size-10 shrink-0 rounded-full object-cover" />
      ) : (
        <FriendAvatar id={r.id} name={name} />
      )}
      <span className="min-w-0 flex-1">
        <span className="block truncate font-semibold">{name}</span>
        <span className={`block truncate text-sm ${failed ? "text-danger-fg" : "text-muted"}`}>
          {failed ? "Didn't work. Try again." : [genderLabel(r.gender), r.via === "code" ? "By your ID" : "From story"].filter(Boolean).join(" · ")}
        </span>
      </span>
      <button
        type="button"
        disabled={busy}
        onClick={() => void answer("decline")}
        aria-label={`Decline ${name}`}
        className="flex size-10 shrink-0 items-center justify-center rounded-full bg-surface-2 text-fg-2 transition hover:bg-surface-3 active:scale-95 disabled:opacity-50"
      >
        <CloseIcon />
      </button>
      <button
        type="button"
        disabled={busy}
        onClick={() => void answer("accept")}
        aria-label={`Accept ${name}`}
        className="h-10 shrink-0 rounded-full bg-violet-600 px-4 text-sm font-semibold text-white transition hover:bg-violet-500 active:scale-95 disabled:opacity-50"
      >
        Accept
      </button>
    </li>
  );
}

export function FriendsSheet({
  onClose,
  onNavigate,
}: {
  onClose: () => void;
  /** Lets the caller intercept navigation (e.g. to confirm leaving a live chat). */
  onNavigate?: (href: string) => void;
}) {
  const router = useRouter();
  const { friends, requests, error, refresh } = useFriends();
  const names = useFriendNames();

  /** Loads a friend's page and chat before they're opened. */
  const getReady = useCallback(
    (f: FriendSummary) => {
      router.prefetch(`/friends/${f.id}`, { kind: "full" }); // without this only the skeleton
      loadAhead(f);
    },
    [router],
  );
  // The others get ready when a finger or the mouse is on them.
  useEffect(() => friends?.slice(0, LOAD_AHEAD).forEach(getReady), [friends, getReady]);

  return (
    <Sheet onClose={onClose} label="Your friends">
      {(close) => (
        <>
          <div className="flex items-center gap-2.5">
            <h2 className="text-xl font-bold">Your friends</h2>
            {!!friends?.length && (
              <span
                aria-label={`${friends.length} friend${friends.length === 1 ? "" : "s"}`}
                className="rounded-full bg-surface-2 px-2.5 py-0.5 text-sm font-semibold text-fg-2 tabular-nums"
              >
                {friends.length}
              </span>
            )}
            <button
              type="button"
              onClick={close}
              aria-label="Close"
              className="ml-auto flex size-10 items-center justify-center rounded-full bg-surface-2 text-fg-2 transition hover:bg-surface-3 hover:text-fg active:scale-95"
            >
              <CloseIcon />
            </button>
          </div>

          {requests.length > 0 && (
            <section
              aria-label="Friend requests"
              className="mt-4 rounded-2xl border border-violet-400/30 bg-violet-500/10 px-3 py-1.5"
            >
              <h3 className="pt-1 text-sm font-semibold text-accent-fg">
                {requests.length === 1 ? "Wants to be your friend" : `${requests.length} people want to be your friend`}
              </h3>
              <ul>
                {requests.map((r) => (
                  <RequestRow key={r.id} request={r} onDone={refresh} />
                ))}
              </ul>
            </section>
          )}

          <div className="mt-4">
            {error && !friends && <p className="py-4 text-center text-danger-fg">Couldn&apos;t load your friends. Try again.</p>}
            {!error && !friends && <FriendSkeleton />}
            {friends?.length === 0 && (
              <div className="flex flex-col items-center py-4 text-center">
                <span className="flex size-14 items-center justify-center rounded-3xl bg-violet-500/15 text-accent-fg">
                  <PeopleIcon className="size-7" />
                </span>
                <p className="mt-3 text-lg font-semibold">No friends yet</p>
                <p className="mt-1 text-[15px] text-muted">
                  Tap ⋮ in a chat or on a story to add someone, or use a friend ID.
                </p>
              </div>
            )}
            {!!friends?.length && (
              <ul className="-mx-2 flex flex-col">
                {friends.map((f) => {
                  const name = friendName(names[f.id], f);
                  const gender = genderLabel(f.gender ?? null);
                  return (
                    <li key={f.id}>
                      <button
                        type="button"
                        onPointerEnter={() => getReady(f)}
                        onFocus={() => getReady(f)}
                        onClick={() => {
                          const href = `/friends/${f.id}`;
                          if (onNavigate) {
                            close();
                            setTimeout(() => onNavigate(href), 230);
                          } else {
                            router.push(href, navOptions(href));
                          }
                        }}
                        className="flex w-full items-center gap-3 rounded-2xl px-2 py-2.5 text-left transition hover:bg-fg/5"
                      >
                        <FriendAvatar id={f.id} name={name} photo={f.photo} online={f.online} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">
                            {name}
                            {gender && <span className="font-normal text-muted"> · {gender}</span>}
                          </span>
                          <span className={`block truncate text-sm ${f.unread ? "font-medium text-fg" : "text-muted"}`}>
                            {f.lastMessage
                              ? `${f.lastMessage.from === "me" ? "You: " : ""}${f.lastMessage.text}`
                              : "Say hi again 👋"}
                          </span>
                        </span>
                        <UnreadBadge count={f.unread} className="h-6 min-w-6 px-1.5 text-xs" />
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <details className="smooth-details group mt-4 rounded-3xl border border-line-strong">
            <summary className="flex list-none items-center gap-3 rounded-3xl p-3.5 transition-colors hover:bg-fg/5 [&::-webkit-details-marker]:hidden">
              <span className="flex size-10 shrink-0 items-center justify-center rounded-2xl bg-surface-2 text-accent-fg">
                <PersonPlusIcon />
              </span>
              <span className="min-w-0 flex-1">
                <span className="block font-semibold">Add friend by ID</span>
                <span className="block text-sm text-muted">Share yours, or type theirs</span>
              </span>
              <NextIcon className="size-4 text-muted transition-transform duration-200 group-open:rotate-90" />
            </summary>
            <div className="px-3.5 pt-1 pb-3.5">
              <FriendId />
            </div>
          </details>

          <div className="mt-3">
            <BackupCode />
          </div>
        </>
      )}
    </Sheet>
  );
}
