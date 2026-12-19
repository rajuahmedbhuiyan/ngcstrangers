"use client";

import { useState } from "react";
import { BellIcon } from "@/components/chat/Icons";
import { needsHomeScreen, requestAlerts } from "@/lib/notify";
import { setPref, usePrefs } from "@/lib/prefs";
import { SwitchRow } from "./SwitchRow";

/** "Message alerts", for all chats: in the home, chat and friend menus. Says how it went below, or through `onNotice`. */
export function AlertsSwitch({ note, onNotice }: { note?: string; onNotice?: (text: string) => void }) {
  const { alerts } = usePrefs();
  const [result, setResult] = useState<string | null>(null);
  const say = onNotice ?? setResult;

  const toggle = async () => {
    if (alerts) {
      setPref("alerts", false);
      say("Alerts are off.");
      return void import("@/lib/push").then((m) => m.stopPush());
    }
    if (await requestAlerts()) {
      setPref("alerts", true);
      const closedToo = await import("@/lib/push").then((m) => m.startPush()).catch(() => false);
      say(
        closedToo
          ? "Alerts are on. Messages from friends reach you even when this site is closed."
          : "You'll get an alert for new messages while this tab is in the background.",
      );
    } else if (needsHomeScreen()) {
      say(
        "On iPhone, first tap Share, then Add to Home Screen. Open it from there, bring your friends with your backup code (in Friends), and turn this on.",
      );
    } else {
      say("Notifications are blocked. Allow them in your browser's site settings.");
    }
  };

  return (
    <>
      <SwitchRow icon={BellIcon} label="Message alerts" note={note} on={alerts} onClick={() => void toggle()} />
      {result && (
        <p role="status" className="px-3.5 pb-2 text-[13px] text-accent-fg [animation:fade-in_200ms]">
          {result}
        </p>
      )}
    </>
  );
}
