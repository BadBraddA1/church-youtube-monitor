import type { AppConfig } from "./config.js";
import type { StateStore } from "./store.js";
import { AudioMeter } from "./audioMeter.js";
import { normalizeChannel } from "./channel.js";
import { normalizeFacebookPage } from "./facebookPage.js";
import {
  fetchLiveChatPage,
  findLiveBroadcast,
  resolveChannelId,
  YoutubeApiError,
  type LiveBroadcast,
} from "./youtube.js";
import {
  fetchPublicLiveChatPage,
  findLiveBroadcastPublic,
  openPublicChatSession,
  type PublicChatSession,
} from "./youtubePublic.js";
import {
  FacebookApiError,
  fetchFacebookComments,
  findFacebookLive,
  findFacebookLivePublic,
  resolveFacebookPageId,
  type FacebookLive,
} from "./facebook.js";
import type { ChatMessage, PlatformId } from "./types.js";
import { emptyState } from "./types.js";

export class Monitor {
  private ytChannelId: string | null = null;
  private ytLiveChatId: string | null = null;
  private ytChatPageToken: string | undefined;
  private ytPublicChat: PublicChatSession | null = null;
  private ytSeenChat = new Set<string>();
  private ytChat: ChatMessage[] = [];
  private ytLiveTimer: ReturnType<typeof setTimeout> | null = null;
  private ytChatTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly ytAudio: AudioMeter;
  private readonly ytLabel: string;

  private fbPageId: string | null = null;
  private fbSeenChat = new Set<string>();
  private fbChat: ChatMessage[] = [];
  private fbLiveTimer: ReturnType<typeof setTimeout> | null = null;
  private fbChatTimer: ReturnType<typeof setTimeout> | null = null;
  private readonly fbAudio: AudioMeter;
  private readonly fbLabel: string;

  private stopped = false;

  constructor(
    private readonly config: AppConfig,
    private readonly store: StateStore,
  ) {
    const ytRef = normalizeChannel(config.youtubeChannel);
    this.ytLabel = ytRef.handle || ytRef.channelId || config.youtubeChannel;

    let fbPageUrl: string | null = null;
    let fbLabel = "Facebook";
    if (config.facebookEnabled) {
      const fbRef = normalizeFacebookPage(config.facebookPageUrl);
      fbPageUrl = fbRef.pageUrl;
      fbLabel = fbRef.vanity;
      this.fbLabel = fbRef.vanity;
    } else {
      this.fbLabel = "Facebook";
    }

    store.set(
      emptyState(config.youtubeChannel, config.facebookEnabled ? fbPageUrl : null),
    );
    store.patchPlatform("youtube", { label: this.ytLabel, pageUrl: ytRef.channelUrl });
    if (config.facebookEnabled) {
      store.patchPlatform("facebook", {
        enabled: true,
        label: fbLabel,
        pageUrl: fbPageUrl,
      });
    }

    this.ytAudio = this.makeAudio("youtube");
    this.fbAudio = this.makeAudio("facebook");
  }

  private makeAudio(id: PlatformId): AudioMeter {
    return new AudioMeter(
      this.config.silenceDbThreshold,
      this.config.silenceHoldSec,
      (info) => {
        const p = this.store.get()[id];
        if (!p.live) {
          this.store.patchPlatform(id, {
            audio: "unknown",
            audioDb: null,
            silentSince: null,
          });
          return;
        }
        if (info.unavailable) {
          this.store.patchPlatform(id, {
            audio: "unavailable",
            audioDb: null,
            silentSince: null,
          });
          return;
        }
        if (info.silent) {
          const silentSince =
            p.audio === "silent" && p.silentSince
              ? p.silentSince
              : new Date().toISOString();
          this.store.patchPlatform(id, {
            audio: "silent",
            audioDb: info.db,
            silentSince,
          });
          return;
        }
        this.store.patchPlatform(id, {
          audio: "ok",
          audioDb: info.db,
          silentSince: null,
        });
      },
    );
  }

  async start(): Promise<void> {
    await Promise.all([this.startYoutube(), this.startFacebook()]);
  }

  stop(): void {
    this.stopped = true;
    for (const t of [
      this.ytLiveTimer,
      this.ytChatTimer,
      this.fbLiveTimer,
      this.fbChatTimer,
    ]) {
      if (t) clearTimeout(t);
    }
    this.ytAudio.stop();
    this.fbAudio.stop();
  }

  // ---------- YouTube ----------

  private async startYoutube(): Promise<void> {
    try {
      normalizeChannel(this.config.youtubeChannel);
    } catch (err) {
      this.store.patchPlatform("youtube", {
        connection: "error",
        connectionDetail: formatErr(err),
        live: false,
        audio: "unknown",
        silentSince: null,
      });
      return;
    }

    const mode = this.config.hasApiKey ? "API + channel" : "channel only";
    this.store.patchPlatform("youtube", {
      connection: "checking",
      connectionDetail: `Starting (${mode})…`,
    });

    if (this.config.hasApiKey) {
      try {
        this.ytChannelId = await resolveChannelId(
          this.config.youtubeChannel,
          this.config.youtubeApiKey,
        );
        this.store.patchPlatform("youtube", {
          connection: "ok",
          connectionDetail: `API · ${this.ytLabel}`,
        });
      } catch (err) {
        console.warn("[youtube] API resolve failed:", formatErr(err));
        this.store.patchPlatform("youtube", {
          connection: "ok",
          connectionDetail: `Channel · ${this.ytLabel}`,
        });
      }
    } else {
      this.store.patchPlatform("youtube", {
        connection: "ok",
        connectionDetail: `Channel · ${this.ytLabel}`,
      });
    }

    await this.pollYoutubeLive();
  }

  private scheduleYtLive(ms: number): void {
    if (this.stopped) return;
    if (this.ytLiveTimer) clearTimeout(this.ytLiveTimer);
    this.ytLiveTimer = setTimeout(() => void this.pollYoutubeLive(), ms);
  }

  private scheduleYtChat(ms: number): void {
    if (this.stopped) return;
    if (this.ytChatTimer) clearTimeout(this.ytChatTimer);
    this.ytChatTimer = setTimeout(() => void this.pollYoutubeChat(), ms);
  }

  private async detectYoutubeLive(): Promise<LiveBroadcast | null> {
    if (this.config.hasApiKey && this.ytChannelId) {
      try {
        return await findLiveBroadcast(
          this.ytChannelId,
          this.config.youtubeApiKey,
        );
      } catch (err) {
        console.warn("[youtube] API live check failed:", formatErr(err));
      }
    }
    return findLiveBroadcastPublic(this.config.youtubeChannel);
  }

  private async pollYoutubeLive(): Promise<void> {
    if (this.stopped) return;

    if (this.config.hasApiKey && !this.ytChannelId) {
      try {
        this.ytChannelId = await resolveChannelId(
          this.config.youtubeChannel,
          this.config.youtubeApiKey,
        );
      } catch {
        // public path
      }
    }

    try {
      const live = await this.detectYoutubeLive();
      if (!live) {
        const wasLive = this.store.get().youtube.live;
        this.ytLiveChatId = null;
        this.ytChatPageToken = undefined;
        this.ytPublicChat = null;
        this.ytSeenChat.clear();
        this.ytChat = [];
        this.ytAudio.stop();
        if (this.ytChatTimer) {
          clearTimeout(this.ytChatTimer);
          this.ytChatTimer = null;
        }
        this.store.patchPlatform("youtube", {
          connection: "ok",
          connectionDetail: wasLive
            ? `Stream ended · ${this.ytLabel}`
            : `Not live · ${this.ytLabel}`,
          live: false,
          videoId: null,
          videoUrl: null,
          title: null,
          audio: "unknown",
          audioDb: null,
          silentSince: null,
          chat: [],
        });
        this.scheduleYtLive(this.config.livePollMs);
        return;
      }

      const prevId = this.store.get().youtube.videoId;
      const videoUrl = `https://www.youtube.com/watch?v=${live.videoId}`;
      if (prevId !== live.videoId) {
        this.ytChatPageToken = undefined;
        this.ytSeenChat.clear();
        this.ytChat = [];
        this.ytLiveChatId = live.liveChatId;
        this.ytPublicChat = null;
        this.ytAudio.start(live.videoId);
        this.scheduleYtChat(500);
      } else if (live.liveChatId && live.liveChatId !== this.ytLiveChatId) {
        this.ytLiveChatId = live.liveChatId;
        this.ytChatPageToken = undefined;
        this.scheduleYtChat(500);
      }

      this.store.patchPlatform("youtube", {
        connection: "ok",
        connectionDetail: `Live · ${this.ytLabel}`,
        live: true,
        videoId: live.videoId,
        videoUrl,
        title: live.title,
        chat: this.ytChat,
      });
      this.scheduleYtLive(this.config.livePollMs);
    } catch (err) {
      this.store.patchPlatform("youtube", {
        connection: "error",
        connectionDetail: formatErr(err),
      });
      this.scheduleYtLive(20_000);
    }
  }

  private async pollYoutubeChat(): Promise<void> {
    if (this.stopped) return;
    const videoId = this.store.get().youtube.videoId;
    if (!this.store.get().youtube.live || !videoId) return;

    try {
      if (this.config.hasApiKey && this.ytLiveChatId) {
        const page = await fetchLiveChatPage(
          this.ytLiveChatId,
          this.config.youtubeApiKey,
          this.ytChatPageToken,
        );
        this.ingestChat("youtube", page.messages);
        this.ytChatPageToken = page.nextPageToken;
        this.scheduleYtChat(
          Math.max(page.pollingIntervalMillis, this.config.chatPollMs),
        );
        return;
      }

      if (!this.ytPublicChat) {
        this.ytPublicChat = await openPublicChatSession(videoId);
        if (!this.ytPublicChat) {
          this.store.patchPlatform("youtube", {
            connectionDetail: `Live · chat unavailable · ${this.ytLabel}`,
          });
          this.scheduleYtChat(15_000);
          return;
        }
      }

      const page = await fetchPublicLiveChatPage(this.ytPublicChat);
      this.ytPublicChat = {
        ...this.ytPublicChat,
        continuation: page.continuation,
      };
      this.ingestChat("youtube", page.messages);
      this.scheduleYtChat(
        Math.max(page.pollingIntervalMillis, this.config.chatPollMs),
      );
    } catch (err) {
      if (err instanceof YoutubeApiError && err.status === 403) {
        this.ytLiveChatId = null;
        this.ytPublicChat = null;
        this.scheduleYtChat(2_000);
        return;
      }
      console.warn("[youtube] chat:", formatErr(err));
      this.ytPublicChat = null;
      this.scheduleYtChat(8_000);
    }
  }

  // ---------- Facebook ----------

  private async startFacebook(): Promise<void> {
    if (!this.config.facebookEnabled) {
      this.store.patchPlatform("facebook", {
        enabled: false,
        connection: "ok",
        connectionDetail: "Disabled",
      });
      return;
    }

    try {
      normalizeFacebookPage(this.config.facebookPageUrl);
    } catch (err) {
      this.store.patchPlatform("facebook", {
        connection: "error",
        connectionDetail: formatErr(err),
      });
      return;
    }

    const mode = this.config.hasFacebookToken ? "Graph API" : "page only";
    this.store.patchPlatform("facebook", {
      enabled: true,
      connection: "checking",
      connectionDetail: `Starting (${mode})…`,
      pageUrl: normalizeFacebookPage(this.config.facebookPageUrl).pageUrl,
    });

    if (this.config.hasFacebookToken) {
      try {
        const page = await resolveFacebookPageId(
          this.config.facebookPageUrl,
          this.config.facebookAccessToken,
        );
        this.fbPageId = page.id;
        this.store.patchPlatform("facebook", {
          connection: "ok",
          connectionDetail: `API · ${page.name}`,
          label: page.name,
          pageUrl: page.link,
        });
      } catch (err) {
        console.warn("[facebook] Graph resolve failed:", formatErr(err));
        this.store.patchPlatform("facebook", {
          connection: "ok",
          connectionDetail: `Page · ${this.fbLabel} (public probe)`,
        });
      }
    } else {
      this.store.patchPlatform("facebook", {
        connection: "ok",
        connectionDetail: `Page · ${this.fbLabel} (add FACEBOOK_ACCESS_TOKEN for reliable live + comments)`,
      });
    }

    await this.pollFacebookLive();
  }

  private scheduleFbLive(ms: number): void {
    if (this.stopped) return;
    if (this.fbLiveTimer) clearTimeout(this.fbLiveTimer);
    this.fbLiveTimer = setTimeout(() => void this.pollFacebookLive(), ms);
  }

  private scheduleFbChat(ms: number): void {
    if (this.stopped) return;
    if (this.fbChatTimer) clearTimeout(this.fbChatTimer);
    this.fbChatTimer = setTimeout(() => void this.pollFacebookChat(), ms);
  }

  private async detectFacebookLive(): Promise<FacebookLive | null> {
    if (this.config.hasFacebookToken) {
      if (!this.fbPageId) {
        try {
          const page = await resolveFacebookPageId(
            this.config.facebookPageUrl,
            this.config.facebookAccessToken,
          );
          this.fbPageId = page.id;
        } catch {
          // fall through to public
        }
      }
      if (this.fbPageId) {
        try {
          return await findFacebookLive(
            this.fbPageId,
            this.config.facebookAccessToken,
          );
        } catch (err) {
          console.warn("[facebook] Graph live failed:", formatErr(err));
        }
      }
    }
    return findFacebookLivePublic(this.config.facebookPageUrl);
  }

  private async pollFacebookLive(): Promise<void> {
    if (this.stopped || !this.config.facebookEnabled) return;

    try {
      const live = await this.detectFacebookLive();
      if (!live) {
        const wasLive = this.store.get().facebook.live;
        this.fbSeenChat.clear();
        this.fbChat = [];
        this.fbAudio.stop();
        if (this.fbChatTimer) {
          clearTimeout(this.fbChatTimer);
          this.fbChatTimer = null;
        }
        const detail = this.config.hasFacebookToken
          ? wasLive
            ? `Stream ended · ${this.fbLabel}`
            : `Not live · ${this.fbLabel}`
          : wasLive
            ? `Stream ended · ${this.fbLabel}`
            : `Not live / unknown · ${this.fbLabel}`;
        this.store.patchPlatform("facebook", {
          connection: "ok",
          connectionDetail: detail,
          live: false,
          videoId: null,
          videoUrl: null,
          title: null,
          audio: "unknown",
          audioDb: null,
          silentSince: null,
          chat: [],
        });
        this.scheduleFbLive(this.config.livePollMs);
        return;
      }

      const prevId = this.store.get().facebook.videoId;
      if (prevId !== live.videoId) {
        this.fbSeenChat.clear();
        this.fbChat = [];
        this.fbAudio.start(live.videoUrl);
        if (this.config.hasFacebookToken) {
          this.scheduleFbChat(500);
        }
      }

      this.store.patchPlatform("facebook", {
        connection: "ok",
        connectionDetail: `Live · ${this.fbLabel}`,
        live: true,
        videoId: live.videoId,
        videoUrl: live.videoUrl,
        title: live.title,
        chat: this.fbChat,
      });
      this.scheduleFbLive(this.config.livePollMs);
    } catch (err) {
      this.store.patchPlatform("facebook", {
        connection: "error",
        connectionDetail: formatErr(err),
      });
      this.scheduleFbLive(20_000);
    }
  }

  private async pollFacebookChat(): Promise<void> {
    if (this.stopped || !this.config.hasFacebookToken) return;
    const videoId = this.store.get().facebook.videoId;
    if (!this.store.get().facebook.live || !videoId) return;

    try {
      const messages = await fetchFacebookComments(
        videoId,
        this.config.facebookAccessToken,
        this.config.chatHistoryLimit,
      );
      // Facebook comments endpoint returns a batch; merge by id
      this.ingestChat("facebook", messages, true);
      this.scheduleFbChat(this.config.chatPollMs);
    } catch (err) {
      console.warn("[facebook] comments:", formatErr(err));
      this.scheduleFbChat(15_000);
    }
  }

  private ingestChat(
    id: PlatformId,
    messages: ChatMessage[],
    replaceIfFullSnapshot = false,
  ): void {
    const seen = id === "youtube" ? this.ytSeenChat : this.fbSeenChat;
    let chat = id === "youtube" ? this.ytChat : this.fbChat;

    if (replaceIfFullSnapshot && messages.length > 0) {
      // Keep order, add only new; also accept older ones already shown
      let added = false;
      for (const msg of messages) {
        if (seen.has(msg.id)) continue;
        seen.add(msg.id);
        chat.push(msg);
        added = true;
      }
      if (chat.length > this.config.chatHistoryLimit) {
        chat = chat.slice(-this.config.chatHistoryLimit);
      }
      if (id === "youtube") this.ytChat = chat;
      else this.fbChat = chat;
      if (added) {
        this.store.patchPlatform(id, { chat: [...chat] });
      }
      return;
    }

    let added = false;
    for (const msg of messages) {
      if (seen.has(msg.id)) continue;
      seen.add(msg.id);
      chat.push(msg);
      added = true;
    }
    if (chat.length > this.config.chatHistoryLimit) {
      chat = chat.slice(-this.config.chatHistoryLimit);
    }
    if (seen.size > this.config.chatHistoryLimit * 3) {
      const next = new Set(chat.map((m) => m.id));
      if (id === "youtube") this.ytSeenChat = next;
      else this.fbSeenChat = next;
    }
    if (id === "youtube") this.ytChat = chat;
    else this.fbChat = chat;
    if (added) {
      this.store.patchPlatform(id, { chat: [...chat] });
    }
  }
}

function formatErr(err: unknown): string {
  if (err instanceof YoutubeApiError) {
    return err.reason ? `${err.message} (${err.reason})` : err.message;
  }
  if (err instanceof FacebookApiError) {
    return err.code ? `${err.message} (${err.code})` : err.message;
  }
  if (err instanceof Error) return err.message;
  return String(err);
}
