import { allowed, exact, phrases, prefixes } from "./words.js";

/** One spelling for look-alikes: full-width letters, accents, Cyrillic twins, invisible characters. */
const TWINS: Record<string, string> = { а: "a", е: "e", о: "o", р: "p", с: "c", у: "y", х: "x", і: "i", к: "k", м: "m", т: "t", в: "b" };
function normalize(text: string): string {
  return text
    .normalize("NFKD")
    .replace(/[\u0300-\u036f\u00ad\u200b-\u200f\u2060\ufe00-\ufe0f\ufeff]/g, "")
    .normalize("NFC")
    .toLowerCase()
    .replace(/[авекмнорстухі]/g, (c) => TWINS[c] ?? c);
}

const prep = (words: string[]) => words.map(normalize);
const EXACT = new Set(prep(exact));
const PREFIXES = prep(prefixes);
const ALLOWED = prep(allowed);
const PHRASES = phrases.map((p) => p.split(" ").map((alts) => new Set(prep(alts.split("|")))));
/** For starred words (f**k): plain Latin words long enough not to match by accident. */
const STARRABLE = [...EXACT, ...PREFIXES].filter((w) => /^[a-z]{4,}$/.test(w));

const LEET: Record<string, string> = { "0": "o", "1": "i", "3": "e", "4": "a", "5": "s", "7": "t", "@": "a", $: "s", "!": "i" };
const unleet = (w: string, one = "i") => w.replace(/[013457@$!]/g, (c) => (c === "1" ? one : LEET[c]));

const isBadWord = (w: string) => EXACT.has(w) || PREFIXES.some((p) => w.startsWith(p));

/** All the ways one typed word could be read. */
function readings(word: string): string[] {
  const out = new Set([word]);
  if (/[a-z]/.test(word) && /[013457@$!]/.test(word)) {
    out.add(unleet(word));
    out.add(unleet(word, "l"));
  }
  for (const w of [...out]) {
    if (/(.)\1\1/u.test(w)) {
      out.add(w.replace(/(.)\1{2,}/gu, "$1")); // fuuuck -> fuck
      out.add(w.replace(/(.)\1{2,}/gu, "$1$1")); // pusssy -> pussy
    }
    // fuuck -> fuck. Only for longer words, so "ball" never becomes "bal".
    const single = w.replace(/(.)\1+/gu, "$1");
    if (single !== w && single.length >= 4) out.add(single);
  }
  return [...out];
}

function badToken(raw: string): boolean {
  const word = raw.replace(/^[^\p{L}\p{M}\p{N}@$]+|[^\p{L}\p{M}\p{N}$]+$/gu, "");
  if (!word || /^\d+$/.test(word)) return false;

  if (/^[a-z]+\*[a-z*]*[a-z]$/.test(word) && word.length >= 4) {
    const pattern = new RegExp(`^${word.replace(/\*/g, "[a-z]")}$`);
    if (STARRABLE.some((w) => pattern.test(w))) return true;
  }

  // "ma-gi" is checked both as its parts and joined up.
  const parts = word.split(/[^\p{L}\p{M}\p{N}@$!]+/u).filter(Boolean);
  const candidates = parts.length > 1 ? [...parts, parts.join("")] : parts;
  return candidates.some((c) => !ALLOWED.some((a) => c.startsWith(a)) && readings(c).some(isBadWord));
}

const segmenter = new Intl.Segmenter("bn", { granularity: "grapheme" });
const isSingleLetter = (w: string) => [...segmenter.segment(w)].length === 1 && /\p{L}/u.test(w);

/** "f u c k" / "বা ল": letters typed apart. */
function hasSpacedOutWord(tokens: string[]): boolean {
  let run: string[] = [];
  const check = () => {
    const joined = run.join("");
    const enough = run.length >= (/[a-z]/.test(joined) ? 3 : 2);
    if (!enough) return false;
    for (let i = 0; i < run.length - 1; i++) if (badToken(run.slice(i).join(""))) return true;
    return badToken(joined);
  };
  for (const t of tokens) {
    if (isSingleLetter(t)) run.push(t);
    else {
      if (check()) return true;
      run = [];
    }
  }
  return check();
}

function hasPhrase(tokens: string[]): boolean {
  return PHRASES.some((phrase) =>
    tokens.some((_, i) => phrase.every((alts, j) => tokens[i + j] !== undefined && readings(tokens[i + j]).some((r) => alts.has(r)))),
  );
}

/** True when the text has an abusive word in English, Bangla or Banglish. */
export function isAbusive(text: string): boolean {
  const clean = normalize(text);
  if (clean.split(/\s+/).some(badToken)) return true;
  const words = clean.split(/[^\p{L}\p{M}\p{N}@$]+/u).filter(Boolean);
  return hasSpacedOutWord(words) || hasPhrase(words);
}
