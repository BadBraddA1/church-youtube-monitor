import { spawn, type ChildProcess } from "node:child_process";

export type AudioLevelCallback = (info: {
  db: number | null;
  silent: boolean;
  unavailable: boolean;
  detail?: string;
}) => void;

/**
 * Pulls live stream audio via yt-dlp → ffmpeg and reports short-window dBFS.
 * Marks silent when level stays below threshold for holdSec seconds.
 */
export class AudioMeter {
  private yt: ChildProcess | null = null;
  private ffmpeg: ChildProcess | null = null;
  private sourceKey: string | null = null;
  private lastAboveAt = Date.now();
  private stopping = false;
  private restartTimer: ReturnType<typeof setTimeout> | null = null;

  constructor(
    private readonly silenceDbThreshold: number,
    private readonly silenceHoldSec: number,
    private readonly onLevel: AudioLevelCallback,
  ) {}

  /** Accept a YouTube video id or any stream URL yt-dlp understands. */
  start(videoIdOrUrl: string): void {
    if (this.sourceKey === videoIdOrUrl && (this.yt || this.ffmpeg)) {
      return;
    }
    this.stop();
    this.sourceKey = videoIdOrUrl;
    this.stopping = false;
    this.lastAboveAt = Date.now();
    this.spawnPipeline(videoIdOrUrl);
  }

  stop(): void {
    this.stopping = true;
    this.sourceKey = null;
    if (this.restartTimer) {
      clearTimeout(this.restartTimer);
      this.restartTimer = null;
    }
    this.killChildren();
    this.onLevel({ db: null, silent: false, unavailable: true });
  }

  private killChildren(): void {
    for (const proc of [this.ffmpeg, this.yt]) {
      if (!proc) continue;
      try {
        proc.kill("SIGTERM");
      } catch {
        // ignore
      }
    }
    this.ffmpeg = null;
    this.yt = null;
  }

  private scheduleRestart(source: string, delayMs: number): void {
    if (this.stopping || this.sourceKey !== source) return;
    if (this.restartTimer) clearTimeout(this.restartTimer);
    this.restartTimer = setTimeout(() => {
      this.restartTimer = null;
      if (this.stopping || this.sourceKey !== source) return;
      this.killChildren();
      this.spawnPipeline(source);
    }, delayMs);
  }

  private spawnPipeline(videoIdOrUrl: string): void {
    const url = /^https?:\/\//i.test(videoIdOrUrl)
      ? videoIdOrUrl
      : `https://www.youtube.com/watch?v=${videoIdOrUrl}`;

    const yt = spawn(
      "yt-dlp",
      [
        "-f",
        "bestaudio/best",
        "-o",
        "-",
        "--no-playlist",
        "--quiet",
        "--no-warnings",
        url,
      ],
      { stdio: ["ignore", "pipe", "pipe"] },
    );

    const ffmpeg = spawn(
      "ffmpeg",
      [
        "-hide_banner",
        "-loglevel",
        "error",
        "-i",
        "pipe:0",
        "-ac",
        "1",
        "-ar",
        "16000",
        "-f",
        "s16le",
        "pipe:1",
      ],
      { stdio: ["pipe", "pipe", "pipe"] },
    );

    this.yt = yt;
    this.ffmpeg = ffmpeg;

    yt.stdout.pipe(ffmpeg.stdin);
    yt.stderr.on("data", () => {
      // yt-dlp progress/noise; ignore
    });

    let pcm = Buffer.alloc(0);
    const windowSamples = 16000; // ~1s at 16kHz mono s16le

    ffmpeg.stdout.on("data", (chunk: Buffer) => {
      pcm = Buffer.concat([pcm, chunk]);
      while (pcm.length >= windowSamples * 2) {
        const window = pcm.subarray(0, windowSamples * 2);
        pcm = pcm.subarray(windowSamples * 2);
        const db = rmsDbFromS16le(window);
        this.handleDb(db);
      }
    });

    const onExit = (label: string, code: number | null) => {
      if (this.stopping || this.sourceKey !== videoIdOrUrl) return;
      this.onLevel({
        db: null,
        silent: false,
        unavailable: true,
        detail: `${label} exited (${code ?? "?"})`,
      });
      this.scheduleRestart(videoIdOrUrl, 5_000);
    };

    yt.on("exit", (code) => onExit("yt-dlp", code));
    ffmpeg.on("exit", (code) => onExit("ffmpeg", code));
    yt.on("error", (err) => {
      this.onLevel({
        db: null,
        silent: false,
        unavailable: true,
        detail: `yt-dlp: ${err.message}`,
      });
      this.scheduleRestart(videoIdOrUrl, 10_000);
    });
    ffmpeg.on("error", (err) => {
      this.onLevel({
        db: null,
        silent: false,
        unavailable: true,
        detail: `ffmpeg: ${err.message}`,
      });
      this.scheduleRestart(videoIdOrUrl, 10_000);
    });
  }

  private handleDb(db: number): void {
    const now = Date.now();
    if (db >= this.silenceDbThreshold) {
      this.lastAboveAt = now;
    }
    const silent =
      now - this.lastAboveAt >= this.silenceHoldSec * 1000;
    this.onLevel({ db, silent, unavailable: false });
  }
}

function rmsDbFromS16le(buf: Buffer): number {
  const samples = buf.length / 2;
  if (samples === 0) return -100;
  let sumSq = 0;
  for (let i = 0; i < buf.length; i += 2) {
    const sample = buf.readInt16LE(i) / 32768;
    sumSq += sample * sample;
  }
  const rms = Math.sqrt(sumSq / samples);
  if (rms < 1e-9) return -100;
  return 20 * Math.log10(rms);
}

export async function checkBinsAvailable(): Promise<{
  ytdlp: boolean;
  ffmpeg: boolean;
}> {
  // yt-dlp accepts --version; ffmpeg prefers -version ( --version can fail).
  const check = (cmd: string, args: string[]) =>
    new Promise<boolean>((resolve) => {
      const p = spawn(cmd, args, { stdio: "ignore" });
      p.on("error", () => resolve(false));
      p.on("exit", (code) => resolve(code === 0));
    });
  const [ytdlp, ffmpeg] = await Promise.all([
    check("yt-dlp", ["--version"]),
    check("ffmpeg", ["-version"]),
  ]);
  return { ytdlp, ffmpeg };
}
