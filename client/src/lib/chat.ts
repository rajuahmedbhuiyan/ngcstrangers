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
}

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
