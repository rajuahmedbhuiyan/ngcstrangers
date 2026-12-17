export type From = "me" | "stranger";

export const REACTIONS = ["😂", "❤️", "😮", "😢", "😠", "👍"];

export interface Quote {
  id?: string;
  from: From;
  text: string;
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
}

export const whoLabel = (from: From) => (from === "me" ? "You" : "Stranger");

/** Line under a message that wasn't delivered. */
export const failText = (reason?: string) =>
  reason === "abusive" ? "Not sent. Abusive words aren't allowed." : "Not sent";
