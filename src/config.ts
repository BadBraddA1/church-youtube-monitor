import { config as loadEnv } from "dotenv";
import { resolve } from "node:path";

loadEnv({ path: resolve(process.cwd(), ".env") });

function envString(name: string, fallback?: string): string {
  const value = process.env[name]?.trim();
  if (value) return value;
  if (fallback !== undefined) return fallback;
  throw new Error(`Missing required env: ${name}`);
}

function envInt(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number.parseInt(raw, 10);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid integer for ${name}: ${raw}`);
  }
  return n;
}

function envFloat(name: string, fallback: number): number {
  const raw = process.env[name]?.trim();
  if (!raw) return fallback;
  const n = Number.parseFloat(raw);
  if (!Number.isFinite(n)) {
    throw new Error(`Invalid number for ${name}: ${raw}`);
  }
  return n;
}

export interface AppConfig {
  youtubeChannel: string;
  youtubeApiKey: string;
  hasApiKey: boolean;
  facebookPageUrl: string;
  facebookAccessToken: string;
  hasFacebookToken: boolean;
  facebookEnabled: boolean;
  port: number;
  livePollMs: number;
  chatPollMs: number;
  silenceDbThreshold: number;
  silenceHoldSec: number;
  chatHistoryLimit: number;
}

export function loadConfig(): AppConfig {
  const youtubeApiKey = process.env.YOUTUBE_API_KEY?.trim() ?? "";
  const youtubeChannel = envString(
    "YOUTUBE_CHANNEL",
    "https://www.youtube.com/@ArnoldCoC",
  );
  const facebookPageUrl =
    process.env.FACEBOOK_PAGE_URL?.trim() ||
    "https://www.facebook.com/arnoldchurchofchrist";
  const facebookAccessToken = process.env.FACEBOOK_ACCESS_TOKEN?.trim() ?? "";

  return {
    youtubeChannel,
    youtubeApiKey,
    hasApiKey: youtubeApiKey.length > 0,
    facebookPageUrl,
    facebookAccessToken,
    hasFacebookToken: facebookAccessToken.length > 0,
    facebookEnabled: facebookPageUrl.length > 0,
    port: envInt("PORT", 8787),
    livePollMs: envInt("LIVE_POLL_MS", 45_000),
    chatPollMs: envInt("CHAT_POLL_MS", 4_000),
    silenceDbThreshold: envFloat("SILENCE_DB_THRESHOLD", -40),
    silenceHoldSec: envInt("SILENCE_HOLD_SEC", 8),
    chatHistoryLimit: envInt("CHAT_HISTORY_LIMIT", 80),
  };
}
