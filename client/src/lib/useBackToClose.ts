"use client";

import { useCallback, useEffect, useRef } from "react";

const MARK = "ngcOverlay";
const onMark = () => history.state?.[MARK] === true;

/**
 * Makes the phone's Back button (or back swipe) close something full screen instead of leaving the page, like in an
 * app. Adds one history step while it's open. Call the returned function when it closes any other way, to use that
 * step up.
 */
export function useBackToClose(onBack: () => void) {
  const latest = useRef(onBack);
  useEffect(() => {
    latest.current = onBack;
  }, [onBack]);

  useEffect(() => {
    if (!onMark()) history.pushState({ [MARK]: true }, "");
    const onPop = () => {
      if (!onMark()) latest.current();
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  return useCallback(() => {
    if (onMark()) history.back();
  }, []);
}
