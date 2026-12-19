"use client";

import { useState } from "react";
import { EyeOffIcon, GlobeIcon, PeopleIcon, StoryIcon } from "@/components/chat/Icons";
import { menuRow } from "@/components/MenuPopover";
import { Sheet } from "@/components/Sheet";
import { SwitchRow } from "@/components/SwitchRow";
import { setPref, usePrefs } from "@/lib/prefs";
import { getSocket } from "@/lib/socket";
import { showStrangers, unhideEveryone, useStories } from "@/lib/stories";

/** Which stories are on the home page, and whether stranger chats show friends. Kept in this browser. */
export function CustomizeSheet({ onClose }: { onClose: () => void }) {
  const prefs = usePrefs();
  const hidden = useStories()?.hidden ?? 0;
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <Sheet onClose={onClose} label="Customize">
      {(close) => (
        <>
          <h2 className="px-3.5 pb-2 text-lg font-semibold">Customize</h2>
          <SwitchRow
            icon={StoryIcon}
            label="Stories on home"
            note="Turn off to hide the whole row."
            on={prefs.stories}
            onClick={() => setPref("stories", !prefs.stories)}
          />
          <SwitchRow
            icon={GlobeIcon}
            label="Strangers' stories"
            note="Turn off to see only your friends."
            on={prefs.stories && prefs.strangerStories}
            disabled={!prefs.stories}
            onClick={() => showStrangers(!prefs.strangerStories)}
          />
          <SwitchRow
            icon={PeopleIcon}
            label="Show friends in stranger chat"
            note="Tells you both when you're matched with a friend. Turn off and neither of you is told."
            on={prefs.showFriends}
            onClick={() => {
              setPref("showFriends", !prefs.showFriends);
              getSocket().emit("hide_friends", prefs.showFriends);
            }}
          />
          {prefs.stories && hidden > 0 && (
            <button
              type="button"
              className={menuRow}
              onClick={() =>
                void unhideEveryone().catch(() => setNotice("That didn't work. Check your connection and try again."))
              }
            >
              <EyeOffIcon className="size-5 shrink-0 text-muted" />
              <span className="flex min-w-0 flex-1 flex-col">
                <span>Show hidden people again</span>
                <span className="text-[13px] font-normal text-muted">
                  You hid {hidden} {hidden === 1 ? "person" : "people"}.
                </span>
              </span>
            </button>
          )}
          {notice && (
            <p role="status" className="px-3.5 pt-2 text-sm text-muted">
              {notice}
            </p>
          )}
          <button
            type="button"
            onClick={close}
            className="mt-4 w-full rounded-2xl bg-surface-2 py-3 font-semibold hover:bg-surface-3"
          >
            Done
          </button>
        </>
      )}
    </Sheet>
  );
}
