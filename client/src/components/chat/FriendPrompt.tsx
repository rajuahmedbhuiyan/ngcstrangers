"use client";

export interface FriendState {
  /** Shows the card. Stays false for people who were friends before this chat. */
  eligible: boolean;
  me: "none" | "requested" | "declined";
  them: "none" | "requested" | "declined";
  friendId: string | null;
}

const card = "mx-auto my-2 w-full max-w-sm rounded-[24px] border border-line bg-surface/90 p-4 text-center shadow-lg shadow-black/20";
const yesBtn =
  "rounded-full bg-linear-to-r from-violet-600 to-fuchsia-600 px-5 py-2.5 font-semibold text-white transition hover:brightness-110";
const noBtn = "rounded-full border border-line-strong px-5 py-2.5 font-semibold text-muted transition hover:bg-fg/5 hover:text-fg";

export function FriendPrompt({
  state,
  onRespond,
  onOpenFriends,
}: {
  state: FriendState;
  onRespond: (yes: boolean) => void;
  onOpenFriends: () => void;
}) {
  if (!state.eligible) return null;

  if (state.friendId) {
    return (
      <div className={card}>
        <p className="font-semibold">🎉 You&apos;re friends now!</p>
        <p className="mt-1 text-sm text-muted">This chat is now in your Friends.</p>
        <button type="button" onClick={onOpenFriends} className={`mt-3 ${yesBtn}`}>
          Open friends
        </button>
      </div>
    );
  }
  if (state.me === "declined") return null;
  if (state.me === "requested") {
    return (
      <div className={card}>
        {state.them === "declined" ? (
          <p className="text-sm text-muted">They didn&apos;t accept your friend request.</p>
        ) : (
          <>
            <p className="font-semibold">⏳ Friend request sent</p>
            <p className="mt-1 text-sm text-muted">Waiting for them to accept</p>
          </>
        )}
      </div>
    );
  }
  return (
    <div className={card}>
      <p className="font-semibold">
        {state.them === "requested" ? "👋 Stranger sent you a friend request" : "👋 Not strangers anymore?"}
      </p>
      <div className="mt-3 flex justify-center gap-2">
        <button type="button" onClick={() => onRespond(true)} className={yesBtn}>
          {state.them === "requested" ? "Accept" : "Stay in touch"}
        </button>
        <button type="button" onClick={() => onRespond(false)} className={noBtn}>
          No thanks
        </button>
      </div>
    </div>
  );
}
