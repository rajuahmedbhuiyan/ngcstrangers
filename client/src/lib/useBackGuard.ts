"use client";

import { useEffect, useRef } from "react";

const MARK = "ngcGuard";
const onMark = () => history.state?.[MARK] === true;

/**
 * Asks before the browser's Back button (or the phone's back swipe) leaves this page.
 *
 * Browsers can't cancel Back, so while `on` there is one extra history step for this same page. Back uses up that
 * step, which keeps us here and calls `onBack`. Pass `asking` while the question is open: the step is put back once
 * it's answered with "stay", and pressing Back again while it's open really leaves.
 */
export function useBackGuard(on: boolean, asking: boolean, onBack: () => void) {
  const guarded = useRef(false);
  const latest = useRef({ on, onBack });
  useEffect(() => {
    latest.current = { on, onBack };
  }, [on, onBack]);

  useEffect(() => {
    const page = location.pathname;
    guarded.current = onMark(); // still there after a reload
    const onPop = () => {
      const was = guarded.current;
      guarded.current = onMark();
      if (!was || guarded.current || location.pathname !== page) return;
      if (latest.current.on) latest.current.onBack();
      else history.back(); // nothing to ask: skip over our extra step
    };
    window.addEventListener("popstate", onPop);
    return () => window.removeEventListener("popstate", onPop);
  }, []);

  useEffect(() => {
    if (!on || asking || guarded.current) return;
    history.pushState({ [MARK]: true }, "");
    guarded.current = true;
  }, [on, asking]);
}
