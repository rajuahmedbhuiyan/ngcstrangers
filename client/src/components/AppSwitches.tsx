"use client";

import { MoonIcon, MuteIcon, ShieldIcon, SpeakerIcon } from "@/components/chat/Icons";
import { setPref, usePrefs } from "@/lib/prefs";
import { getSocket } from "@/lib/socket";
import { playSound, unlockAudio } from "@/lib/sound";
import { AlertsSwitch } from "./AlertsSwitch";
import { SwitchRow } from "./SwitchRow";

/** Sound, dark mode, alerts and the word filter: in the chat menu and in Customize. */
export function AppSwitches({ onNotice }: { onNotice: (text: string) => void }) {
  const prefs = usePrefs();

  const toggleSound = () => {
    const on = !prefs.sound;
    setPref("sound", on);
    // Turning it on is the tap browsers need before a page may play sound. The chime confirms it works.
    if (on) void unlockAudio().then((ok) => ok && playSound("message"));
  };
  const toggleFilter = () => {
    setPref("filterOff", !prefs.filterOff);
    getSocket().emit("filter_off", !prefs.filterOff);
  };

  return (
    <>
      <SwitchRow icon={prefs.sound ? SpeakerIcon : MuteIcon} label="Sound" on={prefs.sound} onClick={toggleSound} />
      <SwitchRow
        icon={MoonIcon}
        label="Dark mode"
        on={prefs.theme === "dark"}
        onClick={() => setPref("theme", prefs.theme === "dark" ? "light" : "dark")}
      />
      <AlertsSwitch onNotice={onNotice} />
      <SwitchRow icon={ShieldIcon} label="Allow sensitive words" on={prefs.filterOff} onClick={toggleFilter} />
    </>
  );
}
