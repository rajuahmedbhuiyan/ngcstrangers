/** A piece of a message: plain text, or a link with the address it opens. */
export type Part = { text: string; href?: string };

const TLD = "com|net|org|edu|gov|info|io|app|dev|xyz|ai|bd|site|online|shop|blog|live";
const SHORT = "youtu\\.be|t\\.me|wa\\.me|m\\.me|fb\\.me|g\\.co|bit\\.ly|discord\\.gg|forms\\.gle|goo\\.gl";
// Full web addresses, plus bare ones like www.x.y, facebook.com/ngc and youtu.be/abc. Not e-mail addresses.
const LINK = new RegExp(
  `(?<![\\p{L}\\p{N}@._/-])(?:https?://[^\\s<>"]+|(?:www\\.[a-z0-9-]+(?:\\.[a-z0-9-]+)+|(?:${SHORT})(?=/)|(?:[a-z0-9-]+\\.)+(?:${TLD}))(?![\\p{L}\\p{N}@-]|\\.[a-z0-9])(?:[:/?#][^\\s<>"]*)?)`,
  "giu",
);

/** Leaves punctuation after a link out of it: "see x.com/a." or "(x.com)". */
function trimEnd(raw: string): string {
  let s = raw;
  for (;;) {
    const last = s.at(-1) ?? "";
    const unopened = last === ")" && s.split(")").length > s.split("(").length;
    if (!/[.,!?;:'"*\]}\u0964\u2019\u201d]/.test(last) && !unopened) return s;
    s = s.slice(0, -1);
  }
}

function toHref(text: string): string | null {
  try {
    const url = new URL(/^https?:/i.test(text) ? text : `https://${text}`);
    return (url.protocol === "http:" || url.protocol === "https:") && url.hostname.includes(".") ? url.href : null;
  } catch {
    return null;
  }
}

export function splitLinks(text: string): Part[] {
  const parts: Part[] = [];
  let at = 0;
  for (const m of text.matchAll(LINK)) {
    const link = trimEnd(m[0]);
    const href = toHref(link);
    if (!href) continue;
    if (m.index > at) parts.push({ text: text.slice(at, m.index) });
    parts.push({ text: link, href });
    at = m.index + link.length;
  }
  if (at < text.length) parts.push({ text: text.slice(at) });
  return parts;
}
