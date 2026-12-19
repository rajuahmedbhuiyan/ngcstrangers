"use client";

import { BellIcon } from "@/components/chat/Icons";
import { needsHomeScreen, requestAlerts } from "@/lib/notify";
import { setPref, usePrefs } from "@/lib/prefs";
import { SwitchRow } from "./SwitchRow";

/** "Message alerts", for all chats: in the chat menu, the friend menu and Customize. Says through `onNotice` how it went. */
export function AlertsSwitch({ note, onNotice }: { note?: string; onNotice: (text: string) => void }) {
  const { alerts } = usePrefs();

  const toggle = async () => {
    if (alerts) {
      setPref("alerts", false);
      onNotice("Alerts are off.");
      return void import("@/lib/push").then((m) => m.stopPush());
    }
    if (await requestAlerts()) {
      setPref("alerts", true);
      const closedToo = await import("@/lib/push").then((m) => m.startPush()).catch(() => false);
      onNotice(
        closedToo
          ? "Alerts are on. Messages from friends reach you even when this site is closed."
          : "You'll get an alert for new messages while this tab is in the background.",
      );
    } else if (needsHomeScreen()) {
      onNotice(
        "On iPhone, first tap Share, then Add to Home Screen. Open it from there, bring your friends with your backup code (in Friends), and turn this on.",
      );
    } else {
      onNotice("Notifications are blocked. Allow them in your browser's site settings.");
    }
  };

  return <SwitchRow icon={BellIcon} label="Message alerts" note={note} on={alerts} onClick={() => void toggle()} />;
}
