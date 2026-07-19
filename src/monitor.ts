import type { AppConfig } from "./config.js";
import type { StateStore } from "./store.js";
import { AudioMeter } from "./audioMeter.js";
import { normalizeChannel } from "./channel.js";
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
import type { ChatMessage } from "./types.js";

export class Monitor {
  private channelId: string | null = null;
  private liveChatId: string | null = null;
  private chatPageToken: string | undefined;
  private publicChat: PublicChatSession | null = null;
  private seenChatIds = new Set<string>();
  private chat: ChatMessage[] = [];
  private liveTimer: ReturnType<typeof setTimeout> | null = null;
  private chatTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly audio: AudioMeter;
  private readonly channelLabel: string;

  constructor(
    private readonly config: AppConfig,
    private readonly store: StateStore,
  ) {
    this.channelLabel =
      normalizeChannel(config.youtubeChannel).handle ||
      normalizeChannel(config.youtubeChannel).channelId ||
      config.youtubeChannel;

    this.audio = new AudioMeter(
      config.silenceDbThreshold,
      config.silenceHoldSec,
      (info) => {
        if (!this.store.get().live) {
          this.store.patch({
            audio: "unknown",
            audioDb: null,
            silentSince: null,
          });
          return;
        }
        if (info.unavailable) {
          this.store.patch({
            audio: "unavailable",
            audioDb: null,
            silentSince: null,
          });
          return;
        }
        if (info.silent) {
          const prev = this.store.get();
          const silentSince =
            prev.audio === "silent" && prev.silentSince
              ? prev.silentSince
              : new Date().toISOString();
          this.store.patch({
            audio: "silent",
            audioDb: info.db,
            silentSince,
          });
          return;
        }
        this.store.patch({
          audio: "ok",
          audioDb: info.db,
          silentSince: null,
        });
      },
    );
  }

  async start(): Promise<void> {
    try {
      normalizeChannel(this.config.youtubeChannel);
    } catch (err) {
      this.store.patch({
        connection: "error",
        connectionDetail: formatErr(err),
        live: false,
        audio: "unknown",
        silentSince: null,
      });
      return;
    }

    const mode = this.config.hasApiKey ? "API + channel" : "channel only";
    this.store.patch({
      connection: "checking",
      connectionDetail: `Starting (${mode})…`,
    });

    if (this.config.hasApiKey) {
      try {
        this.channelId = await resolveChannelId(
          this.config.youtubeChannel,
          this.config.youtubeApiKey,
        );
        this.store.patch({
          connection: "ok",
          connectionDetail: `API · ${this.channelLabel}`,
        });
      } catch (err) {
        // Fall back to public channel mode if API resolve fails
        this.store.patch({
          connection: "checking",
          connectionDetail: `API resolve failed, using channel page…`,
        });
        console.warn("[monitor] API channel resolve failed:", formatErr(err));
      }
    } else {
      this.store.patch({
        connection: "ok",
        connectionDetail: `Channel · ${this.channelLabel}`,
      });
    }

    await this.pollLive();
  }

  stop(): void {
    this.stopped = true;
    if (this.liveTimer) clearTimeout(this.liveTimer);
    if (this.chatTimer) clearTimeout(this.chatTimer);
    this.audio.stop();
  }

  private scheduleLive(ms: number): void {
    if (this.stopped) return;
    if (this.liveTimer) clearTimeout(this.liveTimer);
    this.liveTimer = setTimeout(() => {
      void this.pollLive();
    }, ms);
  }

  private scheduleChat(ms: number): void {
    if (this.stopped) return;
    if (this.chatTimer) clearTimeout(this.chatTimer);
    this.chatTimer = setTimeout(() => {
      void this.pollChat();
    }, ms);
  }

  private async detectLive(): Promise<LiveBroadcast | null> {
    if (this.config.hasApiKey && this.channelId) {
      try {
        return await findLiveBroadcast(
          this.channelId,
          this.config.youtubeApiKey,
        );
      } catch (err) {
        console.warn("[monitor] API live check failed, trying public:", formatErr(err));
      }
    }
    return findLiveBroadcastPublic(this.config.youtubeChannel);
  }

  private async pollLive(): Promise<void> {
    if (this.stopped) return;

    if (this.config.hasApiKey && !this.channelId) {
      try {
        this.channelId = await resolveChannelId(
          this.config.youtubeChannel,
          this.config.youtubeApiKey,
        );
      } catch {
        // stay on public path
      }
    }

    try {
      const live = await this.detectLive();

      if (!live) {
        const wasLive = this.store.get().live;
        this.liveChatId = null;
        this.chatPageToken = undefined;
        this.publicChat = null;
        this.seenChatIds.clear();
        this.chat = [];
        this.audio.stop();
        if (this.chatTimer) {
          clearTimeout(this.chatTimer);
          this.chatTimer = null;
        }
        this.store.patch({
          connection: "ok",
          connectionDetail: wasLive
            ? `Stream ended · ${this.channelLabel}`
            : `Not live · ${this.channelLabel}`,
          live: false,
          videoId: null,
          title: null,
          audio: "unknown",
          audioDb: null,
          silentSince: null,
          chat: [],
        });
        this.scheduleLive(this.config.livePollMs);
        return;
      }

      const prevId = this.store.get().videoId;
      if (prevId !== live.videoId) {
        this.chatPageToken = undefined;
        this.seenChatIds.clear();
        this.chat = [];
        this.liveChatId = live.liveChatId;
        this.publicChat = null;
        this.audio.start(live.videoId);
        this.scheduleChat(500);
      } else if (live.liveChatId && live.liveChatId !== this.liveChatId) {
        this.liveChatId = live.liveChatId;
        this.chatPageToken = undefined;
        this.scheduleChat(500);
      }

      this.store.patch({
        connection: "ok",
        connectionDetail: `Live · ${this.channelLabel}`,
        live: true,
        videoId: live.videoId,
        title: live.title,
        chat: this.chat,
      });

      this.scheduleLive(this.config.livePollMs);
    } catch (err) {
      this.store.patch({
        connection: "error",
        connectionDetail: formatErr(err),
      });
      this.scheduleLive(20_000);
    }
  }

  private async pollChat(): Promise<void> {
    if (this.stopped) return;
    const videoId = this.store.get().videoId;
    if (!this.store.get().live || !videoId) return;

    try {
      // Prefer official API when we have a key + liveChatId
      if (this.config.hasApiKey && this.liveChatId) {
        const page = await fetchLiveChatPage(
          this.liveChatId,
          this.config.youtubeApiKey,
          this.chatPageToken,
        );
        this.ingestMessages(page.messages);
        this.chatPageToken = page.nextPageToken;
        const interval = Math.max(
          page.pollingIntervalMillis,
          this.config.chatPollMs,
        );
        this.scheduleChat(interval);
        return;
      }

      // Public Innertube chat (no Google Cloud API key required)
      if (!this.publicChat) {
        this.publicChat = await openPublicChatSession(videoId);
        if (!this.publicChat) {
          this.store.patch({
            connectionDetail: `Live · chat unavailable · ${this.channelLabel}`,
          });
          this.scheduleChat(15_000);
          return;
        }
      }

      const page = await fetchPublicLiveChatPage(this.publicChat);
      this.publicChat = {
        ...this.publicChat,
        continuation: page.continuation,
      };
      this.ingestMessages(page.messages);
      const interval = Math.max(
        page.pollingIntervalMillis,
        this.config.chatPollMs,
      );
      this.scheduleChat(interval);
    } catch (err) {
      const detail = formatErr(err);
      if (err instanceof YoutubeApiError && err.status === 403) {
        // Fall back to public chat
        this.liveChatId = null;
        this.publicChat = null;
        this.scheduleChat(2_000);
        return;
      }
      console.warn("[monitor] chat poll:", detail);
      this.publicChat = null;
      this.scheduleChat(8_000);
    }
  }

  private ingestMessages(
    messages: { id: string; author: string; text: string; publishedAt: string }[],
  ): void {
    let added = false;
    for (const msg of messages) {
      if (this.seenChatIds.has(msg.id)) continue;
      this.seenChatIds.add(msg.id);
      this.chat.push(msg);
      added = true;
    }

    if (this.chat.length > this.config.chatHistoryLimit) {
      this.chat = this.chat.slice(-this.config.chatHistoryLimit);
    }

    if (this.seenChatIds.size > this.config.chatHistoryLimit * 3) {
      this.seenChatIds = new Set(this.chat.map((m) => m.id));
    }

    if (added || this.store.get().chat.length !== this.chat.length) {
      this.store.patch({ chat: [...this.chat] });
    }
  }
}

function formatErr(err: unknown): string {
  if (err instanceof YoutubeApiError) {
    return err.reason ? `${err.message} (${err.reason})` : err.message;
  }
  if (err instanceof Error) return err.message;
  return String(err);
}
