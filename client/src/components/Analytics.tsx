"use client";

import { usePathname } from "next/navigation";
import Script from "next/script";
import { useEffect } from "react";

const TITLES: Record<string, string> = {
  "/": "Home",
  "/chat": "Chat",
  "/saved": "Saved chats",
  "/saved/:id": "Saved chat",
  "/friends/:id": "Friend chat",
};

/** Chats are anonymous: Google gets "/friends/:id", never the real id (two friends share one, so it would link them). */
const hideId = (path: string) => path.replace(/^\/(friends|saved)\/.+/, "/$1/:id");

// Google's script only understands the `arguments` object here, not an array.
const gtag: (...args: unknown[]) => void = function () {
  const w = window as unknown as { dataLayer?: unknown[] };
  // eslint-disable-next-line prefer-rest-params
  (w.dataLayer ??= []).push(arguments);
};

let started = false;
let lastPath: string | null = null;

/** Google Analytics: counts page views, without ad tracking. Never sends messages, names or chat ids. */
export function Analytics({ id }: { id: string }) {
  const pathname = usePathname();

  useEffect(() => {
    if (pathname === lastPath) return;
    lastPath = pathname;
    const path = hideId(pathname);
    // "set" also covers what Google sends by itself, such as time spent on the page.
    gtag("set", {
      page_location: location.origin + path + location.search,
      page_title: TITLES[path] ?? path,
    });
    if (!started) {
      started = true;
      gtag("js", new Date());
      gtag("config", id, {
        send_page_view: false, // sent below, with the id hidden
        allow_google_signals: false,
        allow_ad_personalization_signals: false,
      });
    }
    gtag("event", "page_view");
  }, [pathname, id]);

  // Waits until the page has loaded and the browser is idle, so it doesn't slow the page down. Views wait in dataLayer.
  return <Script src={`https://www.googletagmanager.com/gtag/js?id=${id}`} strategy="lazyOnload" />;
}
