import { createServer } from "node:http";
import { readFile } from "node:fs/promises";
import { join, extname } from "node:path";
import { fileURLToPath } from "node:url";
import { loadConfig } from "./config.js";
import { StateStore } from "./store.js";
import { attachSse } from "./sse.js";
import { Monitor } from "./monitor.js";
import { checkBinsAvailable } from "./audioMeter.js";

const __dirname = fileURLToPath(new URL(".", import.meta.url));
const publicDir = join(__dirname, "..", "public");

const MIME: Record<string, string> = {
  ".html": "text/html; charset=utf-8",
  ".css": "text/css; charset=utf-8",
  ".js": "text/javascript; charset=utf-8",
  ".svg": "image/svg+xml",
  ".png": "image/png",
  ".ico": "image/x-icon",
};

async function main(): Promise<void> {
  const config = loadConfig();
  const store = new StateStore();
  const monitor = new Monitor(config, store);

  const bins = await checkBinsAvailable();
  if (!bins.ytdlp || !bins.ffmpeg) {
    console.warn(
      `[warn] Audio meter needs yt-dlp (${bins.ytdlp}) and ffmpeg (${bins.ffmpeg}). Install both on the Pi.`,
    );
  }

  const server = createServer(async (req, res) => {
    const url = new URL(req.url ?? "/", `http://${req.headers.host ?? "localhost"}`);

    if (url.pathname === "/api/state") {
      res.writeHead(200, {
        "Content-Type": "application/json",
        "Cache-Control": "no-store",
      });
      res.end(JSON.stringify(store.get()));
      return;
    }

    if (url.pathname === "/api/events") {
      attachSse(store, req, res);
      return;
    }

    if (url.pathname === "/api/health") {
      res.writeHead(200, { "Content-Type": "application/json" });
      res.end(
        JSON.stringify({
          ok: true,
          bins,
          updatedAt: store.get().updatedAt,
        }),
      );
      return;
    }

    let path = url.pathname === "/" ? "/index.html" : url.pathname;
    if (path.includes("..")) {
      res.writeHead(400).end("Bad path");
      return;
    }

    try {
      const filePath = join(publicDir, path);
      const data = await readFile(filePath);
      const type = MIME[extname(filePath)] ?? "application/octet-stream";
      res.writeHead(200, { "Content-Type": type });
      res.end(data);
    } catch {
      res.writeHead(404).end("Not found");
    }
  });

  server.listen(config.port, "0.0.0.0", () => {
    console.log(`Church Stream Monitor → http://localhost:${config.port}`);
    console.log(`YouTube: ${config.youtubeChannel}`);
    if (config.facebookEnabled) {
      console.log(
        `Facebook: ${config.facebookPageUrl}` +
          (config.hasFacebookToken ? " (Graph token set)" : " (page only)"),
      );
    }
  });

  const shutdown = () => {
    monitor.stop();
    server.close(() => process.exit(0));
  };
  process.on("SIGINT", shutdown);
  process.on("SIGTERM", shutdown);

  await monitor.start();
}

main().catch((err) => {
  console.error(err);
  process.exit(1);
});
