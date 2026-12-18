"use client";

import { useRouter } from "next/navigation";
import { CloseIcon, PeopleIcon } from "@/components/chat/Icons";
import { Sheet } from "@/components/Sheet";
import { defaultFriendName, useFriendNames, useFriends } from "@/lib/friends";
import { navOptions } from "@/lib/nav";
import { FriendAvatar } from "./Avatar";
import { BackupCode } from "./BackupCode";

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

export function FriendsSheet({
  onClose,
  onNavigate,
}: {
  onClose: () => void;
  /** Lets the caller intercept navigation (e.g. to confirm leaving a live chat). */
  onNavigate?: (href: string) => void;
}) {
  const router = useRouter();
  const { friends, error } = useFriends();
  const names = useFriendNames();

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

          <div className="mt-4">
            {error && <p className="py-4 text-center text-danger-fg">Couldn&apos;t load your friends. Try again.</p>}
            {!error && !friends && <FriendSkeleton />}
            {friends?.length === 0 && (
              <div className="flex flex-col items-center py-4 text-center">
                <span className="flex size-14 items-center justify-center rounded-3xl bg-violet-500/15 text-accent-fg">
                  <PeopleIcon className="size-7" />
                </span>
                <p className="mt-3 text-lg font-semibold">No friends yet</p>
                <p className="mt-1 text-[15px] text-muted">In a chat, tap ⋮ then “Send friend request”.</p>
              </div>
            )}
            {!!friends?.length && (
              <ul className="-mx-2 flex flex-col">
                {friends.map((f) => {
                  const name = names[f.id] ?? defaultFriendName(f.since);
                  return (
                    <li key={f.id}>
                      <button
                        type="button"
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
                        <FriendAvatar id={f.id} name={name} online={f.online} />
                        <span className="min-w-0 flex-1">
                          <span className="block truncate font-semibold">{name}</span>
                          <span className={`block truncate text-sm ${f.unread ? "font-medium text-fg" : "text-muted"}`}>
                            {f.lastMessage
                              ? `${f.lastMessage.from === "me" ? "You: " : ""}${f.lastMessage.text}`
                              : "Say hi again 👋"}
                          </span>
                        </span>
                        {f.unread > 0 && (
                          <span className="flex h-6 min-w-6 items-center justify-center rounded-full bg-violet-600 px-1.5 text-xs font-bold text-white">
                            {f.unread > 99 ? "99+" : f.unread}
                          </span>
                        )}
                      </button>
                    </li>
                  );
                })}
              </ul>
            )}
          </div>

          <div className="mt-4">
            <BackupCode />
          </div>
        </>
      )}
    </Sheet>
  );
}
