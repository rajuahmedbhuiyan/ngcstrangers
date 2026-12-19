export type From = "me" | "stranger";

export const REACTIONS = ["😂", "❤️", "😮", "😢", "😠", "👍"];

export interface Quote {
  id?: string;
  from: From;
  text: string;
  /** Set when it answers a story. */
  story?: { id: string; thumb: string | null };
}

export type Reactions = Partial<Record<From, string>>;

export interface ChatMessage {
  id: string;
  from: From;
  text: string;
  at: number | string;
  replyTo?: Quote | null;
  reactions?: Reactions;
  /** Only for my own messages in a live chat. */
  status?: "sending" | "sent" | "failed";
  /** Why it failed, when there is something useful to say. */
  failReason?: string;
  /** A photo message: its size, for laying it out before it loads. `text` is just a placeholder then. */
  image?: { w: number; h: number };
  /** Taken back by who sent it. `text` says so. */
  unsent?: boolean;
}

const UNSENT_TEXT = "This message was unsent";

/** What's left of a message that was taken back: only its place in the chat. */
export const asUnsent = <T extends ChatMessage>(m: T): T => ({
  ...m,
  unsent: true,
  text: UNSENT_TEXT,
  image: undefined,
  replyTo: undefined,
  reactions: undefined,
});

/** For every message in the chat once `id` is taken back: replies to it no longer show what it said. */
export const afterUnsend = <T extends ChatMessage>(m: T, id: string): T =>
  m.id === id ? asUnsent(m) : m.replyTo?.id === id ? { ...m, replyTo: { ...m.replyTo, text: UNSENT_TEXT } } : m;

export const whoLabel = (from: From) => (from === "me" ? "You" : "Stranger");

/** Line under a message that wasn't delivered. */
export const failText = (reason?: string) =>
  reason === "abusive"
    ? "Not sent. Sensitive words are blocked. You can allow them in the menu."
    : reason === "abusive_partner"
      ? "Not sent. The other person keeps sensitive words blocked."
      : reason === "too_big"
        ? "Not sent. That photo is too big."
        : reason === "bad_image"
          ? "Not sent. That photo couldn't be read."
          : reason === "no_answer"
            ? "Not sent. No answer from the server, try again."
            : reason === "story_gone"
              ? "Not sent. This story isn't up anymore."
              : "Not sent";
