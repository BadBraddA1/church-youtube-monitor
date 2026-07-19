const YT_API = "https://www.googleapis.com/youtube/v3";

export class YoutubeApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly reason?: string,
  ) {
    super(message);
    this.name = "YoutubeApiError";
  }
}

async function ytGet<T>(
  path: string,
  params: Record<string, string>,
  apiKey: string,
): Promise<T> {
  const url = new URL(`${YT_API}/${path}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  url.searchParams.set("key", apiKey);

  const res = await fetch(url);
  const body = (await res.json()) as {
    error?: { message?: string; errors?: { reason?: string }[] };
  } & T;

  if (!res.ok) {
    const reason = body.error?.errors?.[0]?.reason;
    throw new YoutubeApiError(
      body.error?.message ?? `YouTube API ${res.status}`,
      res.status,
      reason,
    );
  }

  return body as T;
}

export async function resolveChannelId(
  channelInput: string,
  apiKey: string,
): Promise<string> {
  const raw = channelInput.trim();

  if (/^UC[\w-]{22}$/.test(raw)) {
    return raw;
  }

  const handle = raw.startsWith("@") ? raw.slice(1) : raw.replace(/^https?:\/\/(www\.)?youtube\.com\/@/, "").replace(/\/$/, "");

  if (handle.startsWith("UC") && /^UC[\w-]{22}$/.test(handle)) {
    return handle;
  }

  const byHandle = await ytGet<{ items?: { id: string }[] }>(
    "channels",
    { part: "id", forHandle: handle },
    apiKey,
  );
  if (byHandle.items?.[0]?.id) {
    return byHandle.items[0].id;
  }

  const search = await ytGet<{ items?: { id?: { channelId?: string } }[] }>(
    "search",
    {
      part: "snippet",
      type: "channel",
      q: handle,
      maxResults: "1",
    },
    apiKey,
  );
  const found = search.items?.[0]?.id?.channelId;
  if (found) return found;

  throw new YoutubeApiError(`Could not resolve channel: ${channelInput}`);
}

export interface LiveBroadcast {
  videoId: string;
  title: string;
  liveChatId: string | null;
}

export async function findLiveBroadcast(
  channelId: string,
  apiKey: string,
): Promise<LiveBroadcast | null> {
  const search = await ytGet<{
    items?: { id?: { videoId?: string }; snippet?: { title?: string } }[];
  }>(
    "search",
    {
      part: "snippet",
      channelId,
      eventType: "live",
      type: "video",
      maxResults: "1",
    },
    apiKey,
  );

  const videoId = search.items?.[0]?.id?.videoId;
  if (!videoId) return null;

  const title = search.items?.[0]?.snippet?.title ?? "Live stream";

  const videos = await ytGet<{
    items?: {
      snippet?: { liveBroadcastContent?: string; title?: string };
      liveStreamingDetails?: { activeLiveChatId?: string };
    }[];
  }>(
    "videos",
    {
      part: "snippet,liveStreamingDetails",
      id: videoId,
    },
    apiKey,
  );

  const item = videos.items?.[0];
  if (!item || item.snippet?.liveBroadcastContent !== "live") {
    return null;
  }

  return {
    videoId,
    title: item.snippet?.title ?? title,
    liveChatId: item.liveStreamingDetails?.activeLiveChatId ?? null,
  };
}

export interface FetchedChatMessage {
  id: string;
  author: string;
  text: string;
  publishedAt: string;
}

export interface ChatPage {
  messages: FetchedChatMessage[];
  nextPageToken: string | undefined;
  pollingIntervalMillis: number;
}

export async function fetchLiveChatPage(
  liveChatId: string,
  apiKey: string,
  pageToken?: string,
): Promise<ChatPage> {
  const params: Record<string, string> = {
    part: "snippet,authorDetails",
    liveChatId,
    maxResults: "50",
  };
  if (pageToken) params.pageToken = pageToken;

  const data = await ytGet<{
    items?: {
      id: string;
      snippet?: {
        displayMessage?: string;
        publishedAt?: string;
        type?: string;
      };
      authorDetails?: { displayName?: string };
    }[];
    nextPageToken?: string;
    pollingIntervalMillis?: number;
  }>("liveChat/messages", params, apiKey);

  const messages: FetchedChatMessage[] = [];
  for (const item of data.items ?? []) {
    const type = item.snippet?.type;
    if (type && type !== "textMessageEvent" && type !== "superChatEvent" && type !== "membershipGiftingEvent") {
      // Still show displayMessage when present
    }
    const text = item.snippet?.displayMessage?.trim();
    if (!text) continue;
    messages.push({
      id: item.id,
      author: item.authorDetails?.displayName ?? "Unknown",
      text,
      publishedAt: item.snippet?.publishedAt ?? new Date().toISOString(),
    });
  }

  return {
    messages,
    nextPageToken: data.nextPageToken,
    pollingIntervalMillis: data.pollingIntervalMillis ?? 4000,
  };
}
