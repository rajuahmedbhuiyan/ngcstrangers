import type { Socket } from "socket.io";
import { isAbusive } from "./moderation/filter.js";

export const GENDERS = ["male", "female"] as const;
export const NAME_MAX = 20;

/** What someone chose to tell strangers about themselves. Both parts are optional. */
export interface Profile {
  name: string | null;
  gender: (typeof GENDERS)[number] | null;
}

/** Cleans up what a client sent: anything odd becomes "not set". A name with abusive words is dropped. */
export function cleanProfile(raw: unknown): Profile {
  const { name, gender } = (raw ?? {}) as Record<string, unknown>;
  const n =
    typeof name === "string"
      ? name
          .replace(/[\p{C}]/gu, "")
          .replace(/\s+/g, " ")
          .trim()
          .slice(0, NAME_MAX)
      : "";
  return {
    name: n && !isAbusive(n) ? n : null,
    gender: (GENDERS as readonly unknown[]).includes(gender) ? (gender as Profile["gender"]) : null,
  };
}

/** Each socket sends its profile when it connects (handshake auth) and again whenever it changes. */
export function trackProfile(socket: Socket, onChange: (profile: Profile) => void) {
  socket.data.profile = cleanProfile(socket.handshake.auth?.profile);
  socket.on("profile", (raw: unknown) => {
    socket.data.profile = cleanProfile(raw);
    onChange(socket.data.profile);
  });
}
