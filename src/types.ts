export type ConnectionState = "ok" | "checking" | "error";

export type AudioState = "unknown" | "ok" | "silent" | "unavailable";

export interface ChatMessage {
  id: string;
  author: string;
  text: string;
  publishedAt: string;
}

export interface MonitorState {
  connection: ConnectionState;
  connectionDetail: string;
  live: boolean;
  videoId: string | null;
  title: string | null;
  audio: AudioState;
  audioDb: number | null;
  /** ISO timestamp when silence was declared; null when audio is ok / not tracking */
  silentSince: string | null;
  chat: ChatMessage[];
  updatedAt: string;
}

export function emptyState(): MonitorState {
  return {
    connection: "checking",
    connectionDetail: "Starting…",
    live: false,
    videoId: null,
    title: null,
    audio: "unknown",
    audioDb: null,
    silentSince: null,
    chat: [],
    updatedAt: new Date().toISOString(),
  };
}
