import { getClientId } from "./clientId";
import { SERVER_URL } from "./config";

export interface SavedMessage {
  from: "me" | "stranger";
  text: string;
  at: string;
  replyTo?: { from: "me" | "stranger"; text: string };
  reactions?: { me?: string; stranger?: string };
  unsent?: boolean;
}

export interface SavedChatSummary {
  id: string;
  /** Set when it was with a friend (older servers don't send it). */
  friendId?: string | null;
  createdAt: string;
  updatedAt: string;
  messageCount: number;
  lastMessage: SavedMessage | null;
}

export interface SavedChat {
  id: string;
  /** Set when it was with a friend (older servers don't send it). */
  friendId?: string | null;
  createdAt: string;
  updatedAt: string;
  messages: SavedMessage[];
}

async function request<T>(path: string, init?: RequestInit): Promise<T> {
  const res = await fetch(`${SERVER_URL}${path}`, {
    ...init,
    headers: { "x-client-id": getClientId(), ...init?.headers },
  });
  if (!res.ok) throw new Error(res.status === 404 ? "Chat not found" : `Request failed (${res.status})`);
  return (res.status === 204 ? undefined : await res.json()) as T;
}

export const listSavedChats = () => request<SavedChatSummary[]>("/api/chats");
export const getSavedChat = (id: string) => request<SavedChat>(`/api/chats/${encodeURIComponent(id)}`);
export const deleteSavedChat = (id: string) =>
  request<void>(`/api/chats/${encodeURIComponent(id)}`, { method: "DELETE" });
