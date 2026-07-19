import type { AppConfig } from "./config.js";
import type { StateStore } from "./store.js";
import { AudioMeter } from "./audioMeter.js";
import {
  fetchLiveChatPage,
  findLiveBroadcast,
  resolveChannelId,
  YoutubeApiError,
} from "./youtube.js";
import type { ChatMessage } from "./types.js";

export class Monitor {
  private channelId: string | null = null;
  private liveChatId: string | null = null;
  private chatPageToken: string | undefined;
  private seenChatIds = new Set<string>();
  private chat: ChatMessage[] = [];
  private liveTimer: ReturnType<typeof setTimeout> | null = null;
  private chatTimer: ReturnType<typeof setTimeout> | null = null;
  private stopped = false;
  private readonly audio: AudioMeter;

  constructor(
    private readonly config: AppConfig,
    private readonly store: StateStore,
  ) {
    this.audio = new AudioMeter(
      config.silenceDbThreshold,
      config.silenceHoldSec,
      (info) => {
        if (!this.store.get().live) {
          this.store.patch({ audio: "unknown", audioDb: null });
          return;
        }
        if (info.unavailable) {
          this.store.patch({ audio: "unavailable", audioDb: null });
          return;
        }
        this.store.patch({
          audio: info.silent ? "silent" : "ok",
          audioDb: info.db,
        });
      },
    );
  }

  async start(): Promise<void> {
    if (!this.config.youtubeApiKey) {
      this.store.patch({
        connection: "error",
        connectionDetail:
          "Set YOUTUBE_API_KEY in .env (YouTube Data API v3)",
        live: false,
        audio: "unknown",
      });
      return;
    }

    this.store.patch({
      connection: "checking",
      connectionDetail: "Resolving channel…",
    });

    try {
      this.channelId = await resolveChannelId(
        this.config.youtubeChannel,
        this.config.youtubeApiKey,
      );
      this.store.patch({
        connection: "ok",
        connectionDetail: `Channel ${this.channelId}`,
      });
    } catch (err) {
      this.store.patch({
        connection: "error",
        connectionDetail: formatErr(err),
      });
      this.scheduleLive(15_000);
      return;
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

  private async pollLive(): Promise<void> {
    if (this.stopped) return;

    if (!this.channelId) {
      try {
        this.channelId = await resolveChannelId(
          this.config.youtubeChannel,
          this.config.youtubeApiKey,
        );
      } catch (err) {
        this.store.patch({
          connection: "error",
          connectionDetail: formatErr(err),
        });
        this.scheduleLive(30_000);
        return;
      }
    }

    try {
      const live = await findLiveBroadcast(
        this.channelId,
        this.config.youtubeApiKey,
      );

      if (!live) {
        const wasLive = this.store.get().live;
        this.liveChatId = null;
        this.chatPageToken = undefined;
        this.seenChatIds.clear();
        this.chat = [];
        this.audio.stop();
        if (this.chatTimer) {
          clearTimeout(this.chatTimer);
          this.chatTimer = null;
        }
        this.store.patch({
          connection: "ok",
          connectionDetail: wasLive ? "Stream ended" : "Not live",
          live: false,
          videoId: null,
          title: null,
          audio: "unknown",
          audioDb: null,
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
        this.audio.start(live.videoId);
        if (live.liveChatId) {
          this.scheduleChat(500);
        }
      } else if (live.liveChatId && live.liveChatId !== this.liveChatId) {
        this.liveChatId = live.liveChatId;
        this.chatPageToken = undefined;
        this.scheduleChat(500);
      }

      this.store.patch({
        connection: "ok",
        connectionDetail: "Live",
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
    if (this.stopped || !this.liveChatId) return;

    try {
      const page = await fetchLiveChatPage(
        this.liveChatId,
        this.config.youtubeApiKey,
        this.chatPageToken,
      );

      let added = false;
      for (const msg of page.messages) {
        if (this.seenChatIds.has(msg.id)) continue;
        this.seenChatIds.add(msg.id);
        this.chat.push(msg);
        added = true;
      }

      if (this.chat.length > this.config.chatHistoryLimit) {
        this.chat = this.chat.slice(-this.config.chatHistoryLimit);
      }

      // Bound seen set size
      if (this.seenChatIds.size > this.config.chatHistoryLimit * 3) {
        this.seenChatIds = new Set(this.chat.map((m) => m.id));
      }

      this.chatPageToken = page.nextPageToken;

      if (added || this.store.get().chat.length !== this.chat.length) {
        this.store.patch({ chat: [...this.chat] });
      }

      const interval = Math.max(
        page.pollingIntervalMillis,
        this.config.chatPollMs,
      );
      this.scheduleChat(interval);
    } catch (err) {
      const detail = formatErr(err);
      if (err instanceof YoutubeApiError && err.status === 403) {
        this.store.patch({
          connectionDetail: `Chat: ${detail}`,
        });
        this.scheduleChat(30_000);
        return;
      }
      this.scheduleChat(8_000);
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
