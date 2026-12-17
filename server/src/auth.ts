import type { Request } from "express";

export const CLIENT_ID_RE = /^[0-9a-f]{8}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{4}-[0-9a-f]{12}$/i;

/** The caller's anonymous browser id (also the secret behind their backup code). */
export function ownerFrom(req: Request): string | null {
  const id = req.header("x-client-id");
  return id && CLIENT_ID_RE.test(id) ? id.toLowerCase() : null;
}

/** Simple sliding-window flood guard. */
export function rateLimiter(max: number, windowMs: number) {
  let start = Date.now();
  let count = 0;
  return () => {
    const now = Date.now();
    if (now - start > windowMs) {
      start = now;
      count = 0;
    }
    return ++count <= max;
  };
}
