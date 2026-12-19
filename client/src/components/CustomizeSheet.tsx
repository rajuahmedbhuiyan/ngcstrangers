"use client";

import { useState } from "react";
import { AppSwitches } from "@/components/AppSwitches";
import { EyeOffIcon, GlobeIcon, StoryIcon } from "@/components/chat/Icons";
import { menuRow } from "@/components/MenuPopover";
import { Sheet } from "@/components/Sheet";
import { SwitchRow } from "@/components/SwitchRow";
import { setPref, usePrefs } from "@/lib/prefs";
import { showStrangers, unhideEveryone, useStories } from "@/lib/stories";

const title = "px-3.5 pt-4 pb-1 text-sm font-semibold text-muted";

/** What's on the home page, and how the app behaves. Kept in this browser. */
export function CustomizeSheet({ onClose }: { onClose: () => void }) {
  const prefs = usePrefs();
  const hidden = useStories()?.hidden ?? 0;
  const [notice, setNotice] = useState<string | null>(null);
  return (
    <Sheet onClose={onClose} label="Customize">
      {(close) => (
        <>
          <h2 className="px-3.5 text-lg font-semibold">Customize</h2>
          <h3 className={title}>Stories</h3>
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
          <h3 className={title}>App</h3>
          <AppSwitches onNotice={setNotice} />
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
