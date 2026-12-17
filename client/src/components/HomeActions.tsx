"use client";

import Link from "next/link";
import { useLayoutEffect, useState } from "react";
import { BookmarkIcon, MoonIcon, PeopleIcon, SunIcon } from "@/components/chat/Icons";
import { FriendsSheet } from "@/components/friends/FriendsSheet";
import { useFriends } from "@/lib/friends";
import { FORWARD } from "@/lib/nav";
import { setPref, usePrefs } from "@/lib/prefs";

export function HomeActions() {
  const [open, setOpen] = useState(false);
  // The page stays alive in the background: don't come back to an open sheet.
  useLayoutEffect(() => () => setOpen(false), []);
  const { friends } = useFriends();
  const prefs = usePrefs();
  const unread = friends?.reduce((n, f) => n + f.unread, 0) ?? 0;
  const btn =
    "relative flex size-11 items-center justify-center rounded-2xl border border-line-strong bg-surface/60 text-fg-2 transition duration-200 hover:-translate-y-0.5 hover:border-violet-400/50 hover:bg-surface hover:text-fg active:translate-y-0 active:scale-95";

  return (
    <div className="flex items-center gap-2">
      <Link href="/saved" transitionTypes={FORWARD} className={btn} aria-label="Saved chats" title="Saved chats">
        <BookmarkIcon />
      </Link>
      <button type="button" onClick={() => setOpen(true)} className={btn} aria-label="Friends" title="Friends">
        <PeopleIcon />
        {unread > 0 && (
          <span className="absolute -top-1.5 -right-1.5 flex h-5 min-w-5 items-center justify-center rounded-full bg-violet-600 px-1 text-[11px] font-bold text-white">
            {unread > 99 ? "99+" : unread}
          </span>
        )}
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
      {open && <FriendsSheet onClose={() => setOpen(false)} />}
    </div>
  );
}
