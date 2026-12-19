"use client";

import { useRouter } from "next/navigation";
import { useLayoutEffect, useState } from "react";
import {
  BookmarkIcon,
  DotsIcon,
  FlagIcon,
  MoonIcon,
  PeopleIcon,
  PersonPlusIcon,
  SlidersIcon,
  SunIcon,
} from "@/components/chat/Icons";
import { ProfileSheet } from "@/components/chat/ProfileSheet";
import { AppSwitches } from "@/components/AppSwitches";
import { CustomizeSheet } from "@/components/CustomizeSheet";
import { DeveloperReportSheet } from "@/components/DeveloperReportSheet";
import { FriendIdSheet } from "@/components/friends/FriendId";
import { FriendsSheet } from "@/components/friends/FriendsSheet";
import { UnreadBadge } from "@/components/friends/UnreadBadge";
import { MenuAction, MenuPopover } from "@/components/MenuPopover";
import { ProfileRow } from "@/components/ProfileRow";
import { totalUnread, useFriends } from "@/lib/friends";
import { navOptions } from "@/lib/nav";
import { setPref, usePrefs } from "@/lib/prefs";

type Open = "menu" | "friends" | "profile" | "id" | "customize" | "report";

/** The buttons at the top of the home page. */
export function HomeActions() {
  const router = useRouter();
  const [open, setOpen] = useState<Open | null>(null);
  // The page stays alive in the background: don't come back to an open sheet.
  useLayoutEffect(() => () => setOpen(null), []);
  const { friends, requests } = useFriends();
  const prefs = usePrefs();
  /** Only closes the one it's for: the next one may already be open. */
  const closer = (what: Open) => () => setOpen((now) => (now === what ? null : now));
  const btn =
    "relative flex size-11 items-center justify-center rounded-2xl border border-line-strong bg-surface/60 text-fg-2 transition duration-200 hover:-translate-y-0.5 hover:border-violet-400/50 hover:bg-surface hover:text-fg active:translate-y-0 active:scale-95";

  return (
    <div className="flex items-center gap-2">
      <button type="button" onClick={() => setOpen("friends")} className={btn} aria-label="Friends" title="Friends">
        <PeopleIcon />
        <UnreadBadge count={totalUnread(friends) + requests.length} className="absolute -top-1.5 -right-1.5 h-5 min-w-5 px-1 text-[11px]" />
      </button>
      <button
        type="button"
        onClick={() => setPref("theme", prefs.theme === "dark" ? "light" : "dark")}
        className={btn}
        aria-label={prefs.theme === "dark" ? "Switch to light mode" : "Switch to dark mode"}
        title={prefs.theme === "dark" ? "Light mode" : "Dark mode"}
      >
        {prefs.theme === "dark" ? <SunIcon /> : <MoonIcon />}
      </button>
      <div className="relative">
        <button
          type="button"
          onClick={() => setOpen("menu")}
          className={btn}
          aria-label="Menu"
          aria-expanded={open === "menu"}
          title="Menu"
        >
          <DotsIcon />
        </button>
        <MenuPopover open={open === "menu"} onClose={closer("menu")} label="Menu">
          <ProfileRow onSelect={() => setOpen("profile")} />
          {requests.length > 0 && (
            <MenuAction onSelect={() => setOpen("friends")}>
              <PeopleIcon className="size-5 text-muted" />
              <span className="flex-1">Friend requests</span>
              <UnreadBadge count={requests.length} className="h-6 min-w-6 px-1.5 text-xs" />
            </MenuAction>
          )}
          <MenuAction onSelect={() => setOpen("id")}>
            <PersonPlusIcon className="size-5 text-muted" /> Add friend by ID
          </MenuAction>
          <MenuAction onSelect={() => router.push("/saved", navOptions("/saved"))}>
            <BookmarkIcon className="size-5 text-muted" /> Saved chats
          </MenuAction>
          <div className="mx-3 my-1.5 h-px bg-line-strong" />
          <AppSwitches />
          <div className="mx-3 my-1.5 h-px bg-line-strong" />
          <MenuAction onSelect={() => setOpen("customize")}>
            <SlidersIcon className="size-5 text-muted" /> Customize
          </MenuAction>
          <MenuAction onSelect={() => setOpen("report")}>
            <FlagIcon className="size-5 text-muted" /> Report to developer
          </MenuAction>
        </MenuPopover>
      </div>
      {open === "friends" && <FriendsSheet onClose={closer("friends")} />}
      {open === "profile" && <ProfileSheet onClose={closer("profile")} />}
      {open === "id" && <FriendIdSheet onClose={closer("id")} />}
      {open === "customize" && <CustomizeSheet onClose={closer("customize")} />}
      {open === "report" && <DeveloperReportSheet onClose={closer("report")} />}
    </div>
  );
}
