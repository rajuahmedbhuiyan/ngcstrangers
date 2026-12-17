/** Plain data, so an entry is the same whether it comes from memory or is read back from the journal. */
export interface ConversationState {
  id: string;
  participants: string[];
  startedAt: number;
  ended: { at: number; by: string; reason: "left" | "disconnected" } | null;
  messageCount: number;
  lastMessageAt: number;
}

export interface Reaction {
  by: string;
  emoji: string;
}

export interface ArchivedMessage {
  id: string;
  conversationId: string;
  seq: number;
  sender: string;
  text: string;
  at: number;
  replyTo: { messageId: string; sender: string; text: string } | null;
}

/** Each entry holds the full new state of what changed, so writing one twice does no harm. */
export type Entry =
  | { type: "message"; message: ArchivedMessage; conversation: ConversationState }
  | { type: "reactions"; messageId: string; reactions: Reaction[] }
  | { type: "conversation"; conversation: ConversationState };
