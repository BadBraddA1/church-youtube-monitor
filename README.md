# Church YouTube Live Monitor

Fullscreen kiosk for a **Raspberry Pi 5** that watches your church’s YouTube channel and shows:

1. **LIVE / OFFLINE**
2. **AUDIO OK / NO AUDIO** (silence detected from the stream itself — flashing timer shows how long audio has been gone)
3. **Live chat** (timestamps on every message; “no sound” / “can’t hear” flash for 10s then stay red)
4. **Livestream preview** — muted YouTube embed when live; **SMPTE-style color bars** (“OFF AIR”) when not live

Designed for a TV in the booth or lobby — glanceable from across the room.

## Install on a Raspberry Pi (one command)

On the Pi (Raspberry Pi OS desktop), run:

```bash
curl -fsSL https://raw.githubusercontent.com/BadBraddA1/church-youtube-monitor/main/install.sh | bash
```

That will:

- Clone into `~/church-youtube-monitor`
- Install Node, ffmpeg, yt-dlp, Chromium
- Build the app and write `.env` (uses a placeholder channel)
- Enable **systemd** so the monitor starts on every boot
- Enable **desktop auto-login** + Chromium kiosk autostart

Then reboot:

```bash
sudo reboot
```

Optional overrides:

```bash
curl -fsSL https://raw.githubusercontent.com/BadBraddA1/church-youtube-monitor/main/install.sh | \
  YOUTUBE_CHANNEL=https://www.youtube.com/@YOUR_CHANNEL bash
```

## How it works

- A small Node.js service watches your channel. **You only need a channel** (handle, UC… id, or URL). An optional **YouTube Data API key** makes live/chat checks more official/reliable when set.
- **Channel-only mode** (no API key): loads the channel’s `/live` page for status and uses YouTube’s public live-chat endpoint for messages.
- While live, **yt-dlp + ffmpeg** pull stream audio and measure loudness; if it stays quiet past a threshold, the UI flips to **NO AUDIO** with a flashing elapsed timer (and a flashing preview outline).
- The UI preview window swaps between color bars (offline) and a muted YouTube embed (live) so the booth always has a clear “on air / off air” picture.
- **Chromium** opens `http://localhost:8787` in kiosk mode on boot.
- The browser gets live updates over **Server-Sent Events** (`/api/events`).

## Requirements (Pi 5)

- Raspberry Pi OS with desktop (or Chromium available)
- Network access (install needs sudo for apt packages)
- A channel URL (API key optional)

## Manual / Mac test

```bash
git clone https://github.com/BadBraddA1/church-youtube-monitor.git
cd church-youtube-monitor
cp .env.example .env   # channel left for you to fill in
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

### 3. Configure channel (API key optional)

```bash
cp .env.example .env
nano .env
```

Minimum — channel only:

```bash
YOUTUBE_CHANNEL=https://www.youtube.com/@YOUR_CHANNEL
# YOUTUBE_API_KEY=   # leave blank, or add a Data API v3 key if you want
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

- [ ] `.env` has `YOUTUBE_CHANNEL` (API key optional)
- [ ] `systemctl --user status church-youtube-monitor` is **active**
- [ ] Browser shows LIVE when the church is streaming
- [ ] Chat scrolls during service
- [ ] Mute the sanctuary send briefly → UI shows **NO AUDIO** within ~`SILENCE_HOLD_SEC` (after first live test, tune `SILENCE_DB_THRESHOLD` if needed)
- [ ] Screen does not blank (kiosk script turns off DPMS when `xset` exists)

## Troubleshooting

| Symptom | What to check |
|---------|----------------|
| **ERROR** / channel empty | Set `YOUTUBE_CHANNEL` to handle or URL |
| Channel never goes live | URL/handle typos; try `@YOUR_CHANNEL` or full `https://www.youtube.com/@YOUR_CHANNEL` |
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
