/** Where a message's reaction bar goes: over it, under it, or this many px down from its top (on the message). */
export type BarPlace = "above" | "below" | number;

const BAR_HEIGHT = 54;
const GAP = 8;

/** Picks a place for the bar that's on screen. A message taller than the chat has no room above or below it. */
export function placeBar(message: HTMLElement, chat: HTMLElement | null): BarPlace {
  if (!chat) return "above";
  const m = message.getBoundingClientRect();
  const c = chat.getBoundingClientRect();
  const needed = BAR_HEIGHT + GAP * 2;
  if (m.top - c.top >= needed) return "above";
  if (c.bottom - m.bottom >= needed) return "below";
  return Math.round(c.bottom - GAP - BAR_HEIGHT - m.top);
}
