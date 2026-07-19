import { normalizeFacebookPage } from "./facebookPage.js";
import type { ChatMessage } from "./types.js";

const GRAPH = "https://graph.facebook.com/v21.0";
const UA =
  "Mozilla/5.0 (Macintosh; Intel Mac OS X 10_15_7) AppleWebKit/537.36 (KHTML, like Gecko) Chrome/131.0.0.0 Safari/537.36";

export class FacebookApiError extends Error {
  constructor(
    message: string,
    readonly status?: number,
    readonly code?: number,
  ) {
    super(message);
    this.name = "FacebookApiError";
  }
}

export interface FacebookLive {
  videoId: string;
  title: string;
  videoUrl: string;
}

async function graphGet<T>(
  path: string,
  token: string,
  params: Record<string, string> = {},
): Promise<T> {
  const url = new URL(`${GRAPH}/${path.replace(/^\//, "")}`);
  for (const [k, v] of Object.entries(params)) {
    url.searchParams.set(k, v);
  }
  url.searchParams.set("access_token", token);

  const res = await fetch(url, {
    headers: { "User-Agent": UA },
  });
  const body = (await res.json()) as {
    error?: { message?: string; code?: number };
  } & T;

  if (!res.ok || body.error) {
    throw new FacebookApiError(
      body.error?.message ?? `Facebook Graph ${res.status}`,
      res.status,
      body.error?.code,
    );
  }
  return body as T;
}

export async function resolveFacebookPageId(
  pageInput: string,
  token: string,
): Promise<{ id: string; name: string; link: string }> {
  const ref = normalizeFacebookPage(pageInput);
  const data = await graphGet<{ id: string; name?: string; link?: string }>(
    ref.vanity,
    token,
    { fields: "id,name,link" },
  );
  return {
    id: data.id,
    name: data.name ?? ref.vanity,
    link: data.link ?? ref.pageUrl,
  };
}

export async function findFacebookLive(
  pageId: string,
  token: string,
): Promise<FacebookLive | null> {
  const data = await graphGet<{
    data?: {
      id: string;
      title?: string;
      description?: string;
      status?: string;
      permalink_url?: string;
      video?: { id?: string };
    }[];
  }>(`${pageId}/live_videos`, token, {
    broadcast_status: '["LIVE"]',
    fields: "id,title,description,status,permalink_url,video",
  });

  const item = data.data?.[0];
  if (!item) return null;

  const videoId = item.video?.id || item.id;
  const videoUrl =
    item.permalink_url ||
    `https://www.facebook.com/${pageId}/videos/${videoId}/`;

  return {
    videoId,
    title: item.title || item.description || "Facebook Live",
    videoUrl,
  };
}

export async function fetchFacebookComments(
  videoId: string,
  token: string,
  limit = 50,
): Promise<ChatMessage[]> {
  const data = await graphGet<{
    data?: {
      id: string;
      message?: string;
      created_time?: string;
      from?: { name?: string };
    }[];
  }>(`${videoId}/comments`, token, {
    fields: "id,message,created_time,from",
    order: "chronological",
    filter: "stream",
    limit: String(limit),
  });

  const out: ChatMessage[] = [];
  for (const c of data.data ?? []) {
    const text = c.message?.trim();
    if (!text) continue;
    out.push({
      id: c.id,
      author: c.from?.name ?? "Facebook user",
      text,
      publishedAt: c.created_time ?? new Date().toISOString(),
    });
  }
  return out;
}

/**
 * Best-effort public live probe (no token). Facebook often blocks this;
 * returns null when it cannot confirm a live video.
 */
export async function findFacebookLivePublic(
  pageInput: string,
): Promise<FacebookLive | null> {
  const ref = normalizeFacebookPage(pageInput);
  const urls = [
    `${ref.pageUrl}/live`,
    ref.pageUrl,
    `${ref.pageUrl}/videos`,
  ];

  for (const url of urls) {
    try {
      const res = await fetch(url, {
        headers: {
          "User-Agent": UA,
          "Accept-Language": "en-US,en;q=0.9",
        },
        redirect: "follow",
      });
      if (!res.ok) continue;
      const html = await res.text();

      // Strong signal: BroadcastEvent JSON-LD
      if (
        /"isLiveBroadcast"\s*:\s*true/i.test(html) ||
        /itemprop="isLiveBroadcast"\s+content="True"/i.test(html)
      ) {
        const vid =
          html.match(/\/videos\/(\d{8,})\//)?.[1] ||
          html.match(/"video_id"\s*:\s*"(\d+)"/)?.[1] ||
          html.match(/"videoID"\s*:\s*"(\d+)"/)?.[1];
        if (vid) {
          const title =
            html.match(/<meta\s+property="og:title"\s+content="([^"]+)"/i)?.[1] ||
            "Facebook Live";
          return {
            videoId: vid,
            title: decodeHtml(title),
            videoUrl: `https://www.facebook.com/${ref.vanity}/videos/${vid}/`,
          };
        }
      }

      // Live badge near a video permalink
      const liveNearVideo = html.match(
        /\/videos\/(\d{8,})\/[^"]{0,200}?(?:is_live(?:_streaming)?|LIVE_NOW|"status":"LIVE")/i,
      );
      if (liveNearVideo?.[1]) {
        return {
          videoId: liveNearVideo[1],
          title: "Facebook Live",
          videoUrl: `https://www.facebook.com/${ref.vanity}/videos/${liveNearVideo[1]}/`,
        };
      }
    } catch {
      // try next URL
    }
  }

  return null;
}

function decodeHtml(s: string): string {
  return s
    .replace(/&amp;/g, "&")
    .replace(/&quot;/g, '"')
    .replace(/&#039;/g, "'")
    .replace(/&lt;/g, "<")
    .replace(/&gt;/g, ">");
}
