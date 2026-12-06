# Church YouTube Monitor

Fullscreen kiosk for a **Raspberry Pi 5** that watches your church’s **YouTube** and **Facebook** pages side by side:

1. **LIVE / OFFLINE** per platform
2. **AUDIO OK / NO AUDIO** (silence timer with flash)
3. **Live chat / comments** (timestamps; “no sound” alerts flash 10s then stay red)
4. **Preview** — live embed when on-air; color bars (YouTube) or page plugin (Facebook) when offline

Designed for a TV in the booth or lobby — glanceable from across the room.

Set your channel in `.env` (the installer will not overwrite a non-empty `YOUTUBE_CHANNEL` already on the Pi):

- `YOUTUBE_CHANNEL` — required (example: `https://www.youtube.com/@YourChurch`)
- `FACEBOOK_PAGE_URL` — optional; leave blank if you are not watching Facebook

## Install on a Raspberry Pi (one command)

On the Pi (Raspberry Pi OS desktop), run:

```bash
curl -fsSL https://raw.githubusercontent.com/BadBraddA1/church-youtube-monitor/main/install.sh | bash
```

That will:

- Clone into `~/church-youtube-monitor`
- Install Node, ffmpeg, yt-dlp, Chromium
- Build the app and write `.env` if it is missing (placeholder channel; edit it before the first service)
- Enable **systemd** so the monitor starts on every boot
- Enable **desktop auto-login** + Chromium kiosk autostart

Then reboot:

```bash
sudo reboot
```

Optional overrides:

```bash
curl -fsSL https://raw.githubusercontent.com/BadBraddA1/church-youtube-monitor/main/install.sh | \
  YOUTUBE_CHANNEL=https://www.youtube.com/@YourChurch \
  FACEBOOK_PAGE_URL=https://www.facebook.com/YourChurch \
  bash
```

## How it works

- **YouTube:** channel URL is enough (optional YouTube Data API key). Live status, muted embed, chat, and stream-audio silence detection.
- **Facebook:** page URL is enough to show the page plugin. For **reliable LIVE detection + comments**, add a Meta **Page access token** (`FACEBOOK_ACCESS_TOKEN`). Public probing is best-effort because Facebook blocks most logged-out scrapes.
- While live, **yt-dlp + ffmpeg** meter stream loudness (Facebook audio often needs a token/cookies and may show `AUDIO ?`).
- **Chromium** opens `http://localhost:8787` in kiosk mode on boot.

### Optional Facebook Graph token

1. Create a Meta app at [developers.facebook.com](https://developers.facebook.com/)
2. Add **Facebook Login** / Pages permissions: `pages_read_engagement`, `pages_read_user_content`, `pages_show_list`
3. Generate a **Page access token** for your church’s Facebook Page
4. Put it in `.env` as `FACEBOOK_ACCESS_TOKEN=...` and restart the service

Without a token, Facebook still appears on the kiosk (timeline plugin) and will flip to LIVE if the public probe finds a live video.

## Requirements (Pi 5)

- Raspberry Pi OS with desktop (or Chromium available)
- Network access (install needs sudo for apt packages)
- YouTube channel URL (API key optional)
- Facebook page URL (Page access token optional but recommended)

## Manual / Mac test

```bash
git clone https://github.com/BadBraddA1/church-youtube-monitor.git
cd church-youtube-monitor
cp .env.example .env   # then set YOUTUBE_CHANNEL (and Facebook if you want it)
npm ci
npm run dev
# open http://localhost:8787
```

## First-time setup (manual Pi, if not using install.sh)

### 1. Copy the project onto the Pi

```bash
git clone https://github.com/BadBraddA1/church-youtube-monitor.git ~/church-youtube-monitor
cd ~/church-youtube-monitor
```

### 2. Install system deps

```bash
chmod +x scripts/*.sh install.sh
./scripts/setup-deps.sh
```

### 3. Configure channel / page (API keys optional)

```bash
cp .env.example .env
nano .env
```

Minimum:

```bash
YOUTUBE_CHANNEL=https://www.youtube.com/@YourChurch
FACEBOOK_PAGE_URL=
# YOUTUBE_API_KEY=            # optional
# FACEBOOK_ACCESS_TOKEN=      # optional but recommended for FB live + comments
```

Optional API key (Google Cloud → enable YouTube Data API v3 → create key): used when present; if blank, channel-page mode is used automatically.

Optional tuning:

| Variable | Meaning | Default |
|----------|---------|---------|
| `PORT` | Local web UI port | `8787` |
| `LIVE_POLL_MS` | How often to re-check live status | `45000` |
| `CHAT_POLL_MS` | Minimum chat poll interval | `4000` |
| `SILENCE_DB_THRESHOLD` | dBFS below this = silence | `-40` |
| `SILENCE_HOLD_SEC` | Seconds of silence before **NO AUDIO** | `8` |
| `CHAT_HISTORY_LIMIT` | Messages kept on screen | `80` |

### 4. Build and install boot services

```bash
npm ci
npm run build
./scripts/install-pi.sh
```

That enables:

- `systemd --user` service `church-youtube-monitor` (API + UI)
- Desktop autostart for Chromium kiosk

Reboot once, or:

```bash
systemctl --user restart church-youtube-monitor
~/church-youtube-monitor/scripts/start-kiosk.sh
```

## Laptop / quick test (no kiosk)

```bash
cp .env.example .env   # add key + channel
npm ci
npm run dev
# open http://localhost:8787
```

Health check: `http://localhost:8787/api/health`  
JSON snapshot: `http://localhost:8787/api/state`

## Boot checklist (Pi)

- [ ] `.env` has `YOUTUBE_CHANNEL` and `FACEBOOK_PAGE_URL` (tokens optional)
- [ ] `systemctl --user status church-youtube-monitor` is **active**
- [ ] Browser shows LIVE when the church is streaming
- [ ] Chat scrolls during service
- [ ] Mute the sanctuary send briefly → UI shows **NO AUDIO** within ~`SILENCE_HOLD_SEC` (after first live test, tune `SILENCE_DB_THRESHOLD` if needed)
- [ ] Screen does not blank (kiosk script turns off DPMS when `xset` exists)

## Troubleshooting

| Symptom | What to check |
|---------|----------------|
| **ERROR** / channel empty | Set `YOUTUBE_CHANNEL` to handle or URL |
| Channel never goes live | URL/handle typos; try `@YourChurch` or the full `https://www.youtube.com/@YourChurch` |
| LIVE but no chat | Chat may be disabled on the stream; or retry — public chat re-opens session automatically |
| **AUDIO ?** | Install/update `yt-dlp` and `ffmpeg`; live stream must be publicly accessible |
| Kiosk doesn’t open | Autostart desktop file under `~/.config/autostart/`; run `scripts/start-kiosk.sh` manually |
| Quota errors (API mode) | One Pi + one channel is normally fine; leave `YOUTUBE_API_KEY` blank to use channel-only mode |

Useful logs:

```bash
journalctl --user -u church-youtube-monitor -f
```

## Project layout

```
church-youtube-monitor/
  src/           Node/TS service (config, YouTube, chat, audio meter, SSE)
  public/        Fullscreen kiosk UI
  scripts/       Pi deps, kiosk start, install
  deploy/        systemd unit + autostart .desktop
  .env.example   Config template
```

## Notes

- Audio detection measures **decoded YouTube stream loudness**, not a local sound-board mic.
- Chat uses the official Live Chat API (scraping is not used).
- Never commit `.env` — it stays gitignored.
