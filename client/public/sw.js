/**
 * Shows messages from friends while the site is closed. It does nothing else: pages and files load as if it weren't here.
 * Only installed when someone turns on message alerts (src/lib/push.ts).
 */

/** The names this person gave their friends. They're only in this browser, put here by src/lib/push.ts. */
async function friendNames() {
  try {
    const saved = await (await caches.open("ngc-push")).match("/friend-names");
    return saved ? await saved.json() : {};
  } catch {
    return {};
  }
}

const defaultName = (since) =>
  `Friend from ${new Date(since).toLocaleDateString([], { month: "short", day: "numeric" })}`;

self.addEventListener("install", () => self.skipWaiting());
self.addEventListener("activate", (event) => event.waitUntil(self.clients.claim()));

self.addEventListener("push", (event) => {
  const show = async () => {
    const { friendId, since, name, text } = event.data.json();
    await self.registration.showNotification((await friendNames())[friendId] || name || defaultName(since), {
      body: text,
      icon: "/icon-192.png",
      tag: friendId, // one for each friend: a new message replaces the last
      renotify: true,
    });
  };
  event.waitUntil(show());
});

self.addEventListener("notificationclick", (event) => {
  event.notification.close();
  const url = `/friends/${event.notification.tag}`;
  const open = async () => {
    const tabs = await self.clients.matchAll({ type: "window", includeUncontrolled: true });
    const path = (tab) => new URL(tab.url).pathname;
    const there = tabs.find((tab) => path(tab) === url);
    if (there) return there.focus();
    // Any other tab can go there, except one that may be in the middle of a chat with a stranger.
    const free = tabs.find((tab) => path(tab) !== "/chat");
    if (!free) return self.clients.openWindow(url);
    try {
      await (await free.focus()).navigate(url);
    } catch {
      await self.clients.openWindow(url);
    }
  };
  event.waitUntil(open());
});
