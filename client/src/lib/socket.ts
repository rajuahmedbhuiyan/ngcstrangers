"use client";

import { useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";
import { getClientId } from "./clientId";
import { SERVER_URL } from "./config";
import { getPrefs } from "./prefs";
import { onProfileChange, publicProfile } from "./profile";

let socket: Socket | null = null;
let onlineCount: number | null = null;
const onlineListeners = new Set<() => void>();
const connectionListeners = new Set<() => void>();

/**
 * Nobody is looking at this tab, so friends' messages come as notifications. On a computer a window can be in view while
 * its owner works in another one: that counts too. Phones show one thing at a time (and don't all report focus).
 */
const isAway = () =>
  document.visibilityState === "hidden" || (matchMedia("(pointer: fine)").matches && !document.hasFocus());

/** One shared connection for the whole app (kept alive across page navigations). */
export function getSocket(): Socket {
  if (!socket) {
    let toldAway: boolean | undefined;
    /** Only when it changed. While disconnected, `auth` below tells it. */
    const tellAway = () => {
      if (socket?.connected && toldAway !== isAway()) socket.emit("hidden", (toldAway = isAway()));
    };
    socket = io(SERVER_URL, {
      // A function, so every reconnect sends the current settings too.
      // canCheck: we answer the server's "still searching?" before it pairs us (see the chat page).
      auth: (cb) =>
        cb({
          clientId: getClientId(),
          filterOff: getPrefs().filterOff,
          hidesFriends: !getPrefs().showFriends,
          profile: publicProfile(),
          canCheck: true,
          hidden: (toldAway = isAway()),
        }),
      transports: ["websocket", "polling"],
      timeout: 8000, // give up on a stuck attempt sooner than the default 20s
    });
    // Back online (wifi found, phone unlocked): don't wait for the next scheduled retry.
    window.addEventListener("online", reconnectNow);
    document.addEventListener("visibilitychange", () => {
      tellAway();
      if (document.visibilityState === "visible") reconnectNow();
    });
    window.addEventListener("focus", tellAway);
    window.addEventListener("blur", tellAway);
    // A changed profile reaches the stranger right away (and goes with every reconnect via auth above).
    onProfileChange(() => socket?.emit("profile", publicProfile()));
    const connectionChanged = () => connectionListeners.forEach((l) => l());
    socket.on("connect", connectionChanged);
    socket.on("disconnect", (reason) => {
      connectionChanged();
      // The server dropped a connection that seemed dead (e.g. a phone that was locked). Socket.IO doesn't
      // retry by itself after that, so come straight back.
      if (reason === "io server disconnect") socket?.connect();
    });
    socket.on("online", (n: number) => {
      onlineCount = n;
      onlineListeners.forEach((l) => l());
    });
  }
  return socket;
}

/** If we're offline, drop any stuck attempt and connect again right away. */
export function reconnectNow() {
  const s = getSocket();
  if (s.connected) return;
  s.disconnect();
  s.connect();
}

function subscribe(listener: () => void) {
  getSocket();
  onlineListeners.add(listener);
  return () => onlineListeners.delete(listener);
}

/** Live number of people connected right now (null until the first update arrives). */
export function useOnlineCount(): number | null {
  return useSyncExternalStore(
    subscribe,
    () => onlineCount,
    () => null,
  );
}

function subscribeConnection(listener: () => void) {
  getSocket();
  connectionListeners.add(listener);
  return () => connectionListeners.delete(listener);
}

/** Whether we're connected to the server right now. */
export function useConnected(): boolean {
  return useSyncExternalStore(
    subscribeConnection,
    () => socket?.connected ?? false,
    () => false,
  );
}
