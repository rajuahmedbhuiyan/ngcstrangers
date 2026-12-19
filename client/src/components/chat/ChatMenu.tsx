"use client";

import { AppSwitches } from "@/components/AppSwitches";
import { UnreadBadge } from "@/components/friends/UnreadBadge";
import { MenuPopover, menuRow as row } from "@/components/MenuPopover";
import { ProfileRow } from "@/components/ProfileRow";
import { useCloseSheet } from "@/components/Sheet";
import {
  BanIcon,
  BookmarkIcon,
  ExitIcon,
  FlagIcon,
  PeopleIcon,
  PersonPlusIcon,
} from "./Icons";

export interface ChatMenuProps {
  open: boolean;
  onClose: () => void;
  /** Unread messages from friends. */
  unread: number;
  onFriends: () => void;
  canEnd: boolean;
  canModerate: boolean;
  canSave: boolean;
  saving: boolean;
  savedId: string | null;
  isSaved: boolean;
  /** What the friend option does right now; null hides it. */
  friendAction: "send" | "accept" | null;
  onFriendRequest: () => void;
  onEnd: () => void;
  onReport: () => void;
  onBlock: () => void;
  onSave: () => void;
  /** Opens the optional profile sheet (photo, name, gender). */
  onProfile: () => void;
  onNotice: (text: string) => void;
  /** Leaving the page (asks first while a chat is live). */
  onNavigate: (href: string) => void;
}

const Divider = () => <div className="mx-3 my-1 h-px bg-line-strong" />;

function MenuList(p: ChatMenuProps) {
  const close = useCloseSheet();
  /** Close with animation, then act. */
  const act = (fn: () => void) => () => {
    close();
    setTimeout(fn, 160);
  };

  const chatActions = [
    <button key="friends" type="button" className={row} onClick={act(p.onFriends)}>
      <PeopleIcon className="size-5 text-muted" />
      <span className="flex min-w-0 flex-1 flex-col">
        <span>Friends</span>
        {p.unread > 0 && (
          <span className="text-[13px] font-normal text-accent-fg">
            {p.unread === 1 ? "New message" : "New messages"}
          </span>
        )}
      </span>
      <UnreadBadge count={p.unread} className="h-6 min-w-6 px-1.5 text-xs" />
    </button>,
    p.friendAction && (
      <button key="friend" type="button" className={`${row} text-accent-fg`} onClick={act(p.onFriendRequest)}>
        <PersonPlusIcon /> {p.friendAction === "accept" ? "Accept friend request" : "Send friend request"}
      </button>
    ),
    p.canEnd && (
      <button key="end" type="button" className={row} onClick={act(p.onEnd)}>
        <ExitIcon className="size-5 text-muted" /> End chat
      </button>
    ),
    p.canModerate && (
      <button key="report" type="button" className={`${row} text-danger-fg`} onClick={act(p.onReport)}>
        <FlagIcon /> Report stranger
      </button>
    ),
    p.canModerate && (
      <button key="block" type="button" className={`${row} text-danger-fg`} onClick={act(p.onBlock)}>
        <BanIcon /> Block stranger
      </button>
    ),
    p.isSaved && p.savedId ? (
      <button
        key="saved"
        type="button"
        className={`${row} text-ok-fg`}
        onClick={act(() => p.onNavigate(`/saved/${p.savedId}`))}
      >
        <BookmarkIcon /> Saved ✓ · View chat
      </button>
    ) : (
      p.canSave &&
      !p.saving && (
        <button key="save" type="button" className={row} onClick={act(p.onSave)}>
          <BookmarkIcon className="size-5 text-muted" /> {p.savedId ? "Save again" : "Save chat"}
        </button>
      )
    ),
  ].filter(Boolean);

  return (
    <div className="flex flex-col">
      {chatActions}
      <Divider />

      <ProfileRow onSelect={p.onProfile} />
      <AppSwitches darkMode onNotice={p.onNotice} />
    </div>
  );
}

export function ChatMenu(p: ChatMenuProps) {
  return (
    <MenuPopover open={p.open} onClose={p.onClose} label="Chat menu">
      <MenuList {...p} />
    </MenuPopover>
  );
}
