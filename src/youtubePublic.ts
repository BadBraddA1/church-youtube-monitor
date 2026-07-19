import type { LiveBroadcast, FetchedChatMessage, ChatPage } from "./youtube.js";
import { normalizeChannel } from "./channel.js";

const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

async function fetchText(url: string): Promise<string> {
  const res = await fetch(url, {
    headers: {
      "User-Agent": UA,
      "Accept-Language": "en-US,en;q=0.9",
    },
    redirect: "follow",
  });
  if (!res.ok) {
    throw new Error(`HTTP ${res.status} fetching ${url}`);
  }
  return res.text();
}

function extractJsonObject(html: string, marker: string): unknown | null {
  const idx = html.indexOf(marker);
  if (idx === -1) return null;
  const start = html.indexOf("{", idx);
  if (start === -1) return null;
  let depth = 0;
  let inStr = false;
  let esc = false;
  for (let i = start; i < html.length; i++) {
    const ch = html[i]!;
    if (inStr) {
      if (esc) {
        esc = false;
      } else if (ch === "\\") {
        esc = true;
      } else if (ch === '"') {
        inStr = false;
      }
      continue;
    }
    if (ch === '"') {
      inStr = true;
      continue;
    }
    if (ch === "{") depth++;
    else if (ch === "}") {
      depth--;
      if (depth === 0) {
        try {
          return JSON.parse(html.slice(start, i + 1));
        } catch {
          return null;
        }
      }
    }
  }
  return null;
}

/**
 * Detect a live stream without a Google Cloud API key by loading the channel /live page.
 */
export async function findLiveBroadcastPublic(
  channelInput: string,
): Promise<LiveBroadcast | null> {
  const ref = normalizeChannel(channelInput);
  const html = await fetchText(ref.liveUrl);

  const player = extractJsonObject(html, "ytInitialPlayerResponse") as {
    videoDetails?: {
      videoId?: string;
      title?: string;
      isLive?: boolean;
      isLiveContent?: boolean;
    };
    microformat?: {
      playerMicroformatRenderer?: {
        liveBroadcastDetails?: { isLiveNow?: boolean };
        title?: { simpleText?: string };
      };
    };
  } | null;

  const details = player?.videoDetails;
  const liveNow =
    player?.microformat?.playerMicroformatRenderer?.liveBroadcastDetails
      ?.isLiveNow === true || details?.isLive === true;

  if (details?.videoId && liveNow) {
    const title =
      details.title ||
      player?.microformat?.playerMicroformatRenderer?.title?.simpleText ||
      "Live stream";
    return {
      videoId: details.videoId,
      title,
      liveChatId: null,
    };
  }

  // Fallback: videoDetails isLive on page (some layouts omit microformat)
  const vidMatch = html.match(
    /"videoDetails":\{"videoId":"([^"]+)","title":"([^"]*)"[^}]*"isLive":true/,
  );
  if (vidMatch) {
    return {
      videoId: vidMatch[1]!,
      title: JSON.parse(`"${vidMatch[2]}"`) as string,
      liveChatId: null,
    };
  }

  return null;
}

export interface PublicChatSession {
  apiKey: string;
  clientVersion: string;
  continuation: string;
}

export async function openPublicChatSession(
  videoId: string,
): Promise<PublicChatSession | null> {
  const html = await fetchText(`https://www.youtube.com/watch?v=${videoId}`);
  const apiKey =
    html.match(/"INNERTUBE_API_KEY":"([^"]+)"/)?.[1] ??
    "AIzaSyAO_FJ2SlqU8Q4STEHLGCilw_Y9_11qcW8";
  const clientVersion =
    html.match(/"INNERTUBE_CLIENT_VERSION":"([^"]+)"/)?.[1] ??
    "2.20260715.04.00";

  const continuation =
    html.match(
      /"liveChatRenderer":\{"continuations":\[\{"reloadContinuationData":\{"continuation":"([^"]+)"/,
    )?.[1] ??
    html.match(
      /"reloadContinuationData":\{"continuation":"([^"]+)"/,
    )?.[1];

  if (!continuation) return null;

  return { apiKey, clientVersion, continuation };
}

export async function fetchPublicLiveChatPage(
  session: PublicChatSession,
): Promise<ChatPage & { continuation: string }> {
  const url = `https://www.youtube.com/youtubei/v1/live_chat/get_live_chat?key=${encodeURIComponent(session.apiKey)}`;
  const res = await fetch(url, {
    method: "POST",
    headers: {
      "Content-Type": "application/json",
      "User-Agent": UA,
    },
    body: JSON.stringify({
      context: {
        client: {
          clientName: "WEB",
          clientVersion: session.clientVersion,
          hl: "en",
          gl: "US",
        },
      },
      continuation: session.continuation,
    }),
  });

  if (!res.ok) {
    throw new Error(`Public live chat HTTP ${res.status}`);
  }

  const data = (await res.json()) as {
    continuationContents?: {
      liveChatContinuation?: {
        actions?: unknown[];
        continuations?: Record<string, { continuation?: string; timeoutMs?: number }>[];
      };
    };
  };

  const liveChat = data.continuationContents?.liveChatContinuation;
  const messages: FetchedChatMessage[] = [];

  for (const action of liveChat?.actions ?? []) {
    const a = action as {
      addChatItemAction?: {
        item?: {
          liveChatTextMessageRenderer?: ChatRenderer;
          liveChatPaidMessageRenderer?: ChatRenderer;
          liveChatMembershipItemRenderer?: ChatRenderer;
        };
      };
    };
    const item = a.addChatItemAction?.item;
    const renderer =
      item?.liveChatTextMessageRenderer ||
      item?.liveChatPaidMessageRenderer ||
      item?.liveChatMembershipItemRenderer;
    if (!renderer) continue;
    const text = runsToText(renderer.message?.runs);
    if (!text) continue;
    messages.push({
      id: renderer.id ?? `${renderer.authorName?.simpleText}-${text}-${renderer.timestampUsec}`,
      author: renderer.authorName?.simpleText ?? "Unknown",
      text,
      publishedAt: renderer.timestampUsec
        ? new Date(Number(renderer.timestampUsec) / 1000).toISOString()
        : new Date().toISOString(),
    });
  }

  let nextContinuation = session.continuation;
  let pollingIntervalMillis = 4000;
  for (const c of liveChat?.continuations ?? []) {
    const block =
      c.invalidationContinuationData ||
      c.timedContinuationData ||
      c.reloadContinuationData;
    if (block?.continuation) {
      nextContinuation = block.continuation;
      if (typeof block.timeoutMs === "number") {
        pollingIntervalMillis = block.timeoutMs;
      }
      break;
    }
  }

  return {
    messages,
    nextPageToken: nextContinuation,
    pollingIntervalMillis,
    continuation: nextContinuation,
  };
}

interface ChatRenderer {
  id?: string;
  timestampUsec?: string;
  authorName?: { simpleText?: string };
  message?: { runs?: { text?: string }[] };
}

function runsToText(runs?: { text?: string }[]): string {
  if (!runs?.length) return "";
  return runs.map((r) => r.text ?? "").join("").trim();
}
