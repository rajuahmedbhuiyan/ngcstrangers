const KEY = "ngc_client_id";
const UUID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/;

function uuidv4(): string {
  if (typeof crypto.randomUUID === "function") return crypto.randomUUID();
  // Fallback for non-secure contexts (e.g. testing over a LAN IP on plain http).
  const b = crypto.getRandomValues(new Uint8Array(16));
  b[6] = (b[6] & 0x0f) | 0x40;
  b[8] = (b[8] & 0x3f) | 0x80;
  const h = Array.from(b, (x) => x.toString(16).padStart(2, "0")).join("");
  return `${h.slice(0, 8)}-${h.slice(8, 12)}-${h.slice(12, 16)}-${h.slice(16, 20)}-${h.slice(20)}`;
}

/** Anonymous, per-browser id. Owns your saved chats, friends and blocks. */
export function getClientId(): string {
  let id = localStorage.getItem(KEY);
  if (!id || !UUID_RE.test(id)) {
    id = uuidv4();
    localStorage.setItem(KEY, id);
  }
  return id;
}

/** Your id shown as a backup code: XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX-XXXX */
export function getBackupCode(): string {
  return getClientId().replace(/-/g, "").toUpperCase().match(/.{4}/g)!.join("-");
}

/** Turns a typed backup code back into an id, or null if it isn't valid. */
export function parseBackupCode(code: string): string | null {
  const hex = code.replace(/[^0-9a-f]/gi, "").toLowerCase();
  if (hex.length !== 32) return null;
  const id = `${hex.slice(0, 8)}-${hex.slice(8, 12)}-${hex.slice(12, 16)}-${hex.slice(16, 20)}-${hex.slice(20)}`;
  return UUID_RE.test(id) ? id : null;
}

/** Switch this browser to another identity (from a backup code). Caller should reload. */
export function switchIdentity(id: string) {
  localStorage.setItem(KEY, id);
  sessionStorage.clear();
}
