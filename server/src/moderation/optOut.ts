import type { Server, Socket } from "socket.io";

/**
 * People can turn the abusive-word filter off in their settings. Each socket says so when it connects
 * (handshake auth) and again whenever the setting changes.
 */
export function trackFilterSetting(socket: Socket) {
  socket.data.filterOff = socket.handshake.auth?.filterOff === true;
  socket.on("filter_off", (off: unknown) => {
    socket.data.filterOff = off === true;
  });
}

/** Whether this person has the filter off in an open tab. Someone who isn't connected keeps it on. */
function filterOff(io: Server, clientId: string): boolean {
  const ids = io.sockets.adapter.rooms.get(`client:${clientId}`);
  if (!ids) return false;
  for (const id of ids) if (io.sockets.sockets.get(id)?.data.filterOff === true) return true;
  return false;
}

/**
 * Why an abusive message can't be sent, or null when it can. It only goes through when both people
 * turned the filter off: one person can't switch it off for someone who didn't agree.
 */
export function abusiveBlock(io: Server, sender: string, receiver: string): "abusive" | "abusive_partner" | null {
  if (!filterOff(io, sender)) return "abusive";
  if (!filterOff(io, receiver)) return "abusive_partner";
  return null;
}
