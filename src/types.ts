export type ConnectionState = "ok" | "checking" | "error";

export type AudioState = "unknown" | "ok" | "silent" | "unavailable";

export type PlatformId = "youtube" | "facebook";

export interface ChatMessage {
  id: string;
  author: string;
  text: string;
  publishedAt: string;
}

export interface PlatformState {
  enabled: boolean;
  id: PlatformId;
  label: string;
  connection: ConnectionState;
  connectionDetail: string;
  live: boolean;
  videoId: string | null;
  /** Permalink / watch URL for embeds and audio metering */
  videoUrl: string | null;
  title: string | null;
  audio: AudioState;
  audioDb: number | null;
  silentSince: string | null;
  chat: ChatMessage[];
  pageUrl: string | null;
}

export interface MonitorState {
  youtube: PlatformState;
  facebook: PlatformState;
  updatedAt: string;
}

export function emptyPlatform(
  id: PlatformId,
  label: string,
  pageUrl: string | null = null,
  enabled = true,
): PlatformState {
  return {
    enabled,
    id,
    label,
    connection: enabled ? "checking" : "ok",
    connectionDetail: enabled ? "Starting…" : "Disabled",
    live: false,
    videoId: null,
    videoUrl: null,
    title: null,
    audio: "unknown",
    audioDb: null,
    silentSince: null,
    chat: [],
    pageUrl,
  };
}

export function emptyState(
  youtubePage: string | null = null,
  facebookPage: string | null = null,
): MonitorState {
  return {
    youtube: emptyPlatform("youtube", "YouTube", youtubePage, Boolean(youtubePage)),
    facebook: emptyPlatform(
      "facebook",
      "Facebook",
      facebookPage,
      Boolean(facebookPage),
    ),
    updatedAt: new Date().toISOString(),
  };
}
