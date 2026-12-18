"use client";

import { UnreadBadge } from "@/components/friends/UnreadBadge";
import { MenuPopover, menuRow as row } from "@/components/MenuPopover";
import { useCloseSheet } from "@/components/Sheet";
import { requestAlerts } from "@/lib/notify";
import { setPref, usePrefs } from "@/lib/prefs";
import { genderLabel, useProfile } from "@/lib/profile";
import { getSocket } from "@/lib/socket";
import { playSound, unlockAudio } from "@/lib/sound";
import {
  BanIcon,
  BellIcon,
  BookmarkIcon,
  ExitIcon,
  FlagIcon,
  MoonIcon,
  MuteIcon,
  PeopleIcon,
  PersonIcon,
  PersonPlusIcon,
  ShieldIcon,
  SpeakerIcon,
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
  /** Opens the optional name & gender sheet. */
  onProfile: () => void;
  onNotice: (text: string) => void;
  /** Leaving the page (asks first while a chat is live). */
  onNavigate: (href: string) => void;
}

function Toggle({ on }: { on: boolean }) {
  return (
    <span
      aria-hidden
      className={`relative h-7 w-12 shrink-0 rounded-full transition-colors duration-200 ${on ? "bg-violet-600" : "bg-surface-3"}`}
    >
      <span
        className={`absolute top-1 left-1 size-5 rounded-full bg-white shadow transition-transform duration-200 ease-out ${
          on ? "translate-x-5" : ""
        }`}
      />
    </span>
  );
}

const Divider = () => <div className="mx-3 my-1 h-px bg-line-strong" />;

function MenuList(p: ChatMenuProps) {
  const prefs = usePrefs();
  const profile = useProfile();
  const profileText = [profile.name, genderLabel(profile.gender)].filter(Boolean).join(" · ");
  const close = useCloseSheet();
  /** Close with animation, then act. */
  const act = (fn: () => void) => () => {
    close();
    setTimeout(fn, 160);
  };

  const toggleAlerts = async () => {
    if (prefs.alerts) return setPref("alerts", false);
    if (await requestAlerts()) {
      setPref("alerts", true);
      p.onNotice("You'll get an alert for new messages while this tab is in the background.");
    } else {
      p.onNotice("Notifications are blocked. Allow them in your browser's site settings.");
    }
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

      <button type="button" className={row} onClick={act(p.onProfile)}>
        <PersonIcon className="size-5 text-muted" />
        <span className="flex min-w-0 flex-1 flex-col">
          <span className="whitespace-nowrap">Name & gender</span>
          <span className="truncate text-[13px] font-normal text-muted">{profileText || "Optional"}</span>
        </span>
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={prefs.sound}
        className={row}
        onClick={() => {
          const on = !prefs.sound;
          setPref("sound", on);
          // Turning it on is the tap browsers need before a page may play sound. The chime confirms it works.
          if (on) void unlockAudio().then((ok) => ok && playSound("message"));
        }}
      >
        {prefs.sound ? <SpeakerIcon className="size-5 text-muted" /> : <MuteIcon className="size-5 text-muted" />}
        <span className="flex-1">Sound</span>
        <Toggle on={prefs.sound} />
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={prefs.theme === "dark"}
        className={row}
        onClick={() => setPref("theme", prefs.theme === "dark" ? "light" : "dark")}
      >
        <MoonIcon className="size-5 text-muted" />
        <span className="flex-1">Dark mode</span>
        <Toggle on={prefs.theme === "dark"} />
      </button>
      <button type="button" role="switch" aria-checked={prefs.alerts} className={row} onClick={toggleAlerts}>
        <BellIcon className="size-5 text-muted" />
        <span className="flex-1">Message alerts</span>
        <Toggle on={prefs.alerts} />
      </button>
      <button
        type="button"
        role="switch"
        aria-checked={prefs.filterOff}
        className={row}
        onClick={() => {
          setPref("filterOff", !prefs.filterOff);
          getSocket().emit("filter_off", !prefs.filterOff);
        }}
      >
        <ShieldIcon className="size-5 text-muted" />
        <span className="flex-1">Allow sensitive words</span>
        <Toggle on={prefs.filterOff} />
      </button>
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
