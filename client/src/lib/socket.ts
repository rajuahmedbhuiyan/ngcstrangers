"use client";

import { useSyncExternalStore } from "react";
import { io, type Socket } from "socket.io-client";
import { getClientId } from "./clientId";
import { SERVER_URL } from "./config";

let socket: Socket | null = null;
let onlineCount: number | null = null;
const onlineListeners = new Set<() => void>();
const connectionListeners = new Set<() => void>();

/** One shared connection for the whole app (kept alive across page navigations). */
export function getSocket(): Socket {
  if (!socket) {
    socket = io(SERVER_URL, {
      auth: { clientId: getClientId() },
      transports: ["websocket", "polling"],
      timeout: 8000, // give up on a stuck attempt sooner than the default 20s
    });
    // Back online (wifi found, phone unlocked): don't wait for the next scheduled retry.
    window.addEventListener("online", reconnectNow);
    document.addEventListener("visibilitychange", () => {
      if (document.visibilityState === "visible") reconnectNow();
    });
    const connectionChanged = () => connectionListeners.forEach((l) => l());
    socket.on("connect", connectionChanged);
    socket.on("disconnect", connectionChanged);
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
