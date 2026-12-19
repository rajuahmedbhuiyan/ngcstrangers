"use client";

import { useEffect } from "react";
import { getPrefs } from "@/lib/prefs";

/** Keeps notifications working for people who turned them on. Waits until the page is done; loads nothing for others. */
export function PushSetup() {
  useEffect(() => {
    if (!getPrefs().alerts) return;
    const start = () => void import("@/lib/push").then((m) => m.startPush()).catch(() => {});
    if (typeof requestIdleCallback === "undefined") {
      const t = setTimeout(start, 2000); // Safari
      return () => clearTimeout(t);
    }
    const idle = requestIdleCallback(start);
    return () => cancelIdleCallback(idle);
  }, []);
  return null;
}
