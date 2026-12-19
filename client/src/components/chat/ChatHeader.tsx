"use client";

import { LogoMark } from "@/components/LogoMark";
import { UnreadBadge } from "@/components/friends/UnreadBadge";
import { totalUnread, useFriends } from "@/lib/friends";
import type { Profile } from "@/lib/profile";
import { useOnlineCount } from "@/lib/socket";
import { ChatMenu, type ChatMenuProps } from "./ChatMenu";
import { DotsIcon, PeopleIcon } from "./Icons";
import { PartnerPhoto } from "./PartnerPhoto";

type Props = {
  title: string;
  /** Who I'm chatting with, for their photo. */
  partner: Profile | null;
  /** We're friends: shows a badge. */
  isFriend: boolean;
  menuOpen: boolean;
  onMenuOpen: (open: boolean) => void;
} & Omit<ChatMenuProps, "open" | "onClose" | "unread">;

export function ChatHeader({ title, partner, isFriend, menuOpen, onMenuOpen, ...menu }: Props) {
  const online = useOnlineCount();
  const { friends, refresh } = useFriends();
  const unread = totalUnread(friends);

  return (
    <header className={`px-3 pt-3 sm:px-4 ${menuOpen ? "relative z-50" : ""}`}>
      <div className="relative mx-auto flex w-full max-w-3xl items-center gap-3 rounded-[24px] border border-line bg-surface/80 py-2.5 pr-2.5 pl-3 shadow-[0_8px_30px_-12px_rgb(0_0_0/0.45)] backdrop-blur-xl">
        <button
          type="button"
          onClick={() => menu.onNavigate("/")}
          aria-label="NGC Strangers home"
          className="shrink-0 rounded-xl transition-transform duration-200 hover:scale-105 active:scale-95"
        >
          <LogoMark className="size-10" />
        </button>
        <PartnerPhoto key={partner?.photo} partner={partner} />
        <div className="min-w-0 flex-1">
          <p key={title} className="truncate text-[15px] font-semibold text-fg [animation:fade-up_220ms_ease-out]">
            {title}
          </p>
          <p className="flex items-center gap-1.5 text-[13px] text-muted">
            <span className="relative flex size-2">
              <span className="absolute inline-flex size-full animate-ping rounded-full bg-emerald-400 opacity-60" />
              <span className="relative inline-flex size-2 rounded-full bg-emerald-400" />
            </span>
            <span className="font-semibold text-fg-2 tabular-nums">
              {online === null ? "…" : online.toLocaleString()}
            </span>
            online
            {isFriend && (
              <span className="ml-1 flex items-center gap-1 rounded-full bg-fg/10 px-2 py-0.5 text-xs font-semibold text-accent-fg [animation:fade-in_200ms_ease-out]">
                <PeopleIcon className="size-3.5" /> Friends
              </span>
            )}
          </p>
        </div>

        <div className="relative">
          <button
            type="button"
            onClick={() => {
              if (!menuOpen) refresh();
              onMenuOpen(!menuOpen);
            }}
            aria-label={unread ? `Menu, ${unread} unread from friends` : "Menu"}
            aria-expanded={menuOpen}
            className={`relative flex size-10 items-center justify-center rounded-full text-fg-2 transition-colors duration-150 hover:bg-fg/5 active:bg-fg/10 ${
              menuOpen ? "bg-fg/10" : ""
            }`}
          >
            <DotsIcon />
            <UnreadBadge count={unread} className="absolute -top-1 left-[23px] h-5 min-w-5 px-1 text-[11px]" />
          </button>
          <ChatMenu {...menu} unread={unread} open={menuOpen} onClose={() => onMenuOpen(false)} />
        </div>
      </div>
    </header>
  );
}
