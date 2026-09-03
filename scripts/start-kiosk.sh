#!/usr/bin/env bash
# Autostart Chromium in kiosk mode pointing at the local monitor UI.
set -euo pipefail

URL="${MONITOR_URL:-http://127.0.0.1:8787}"
WAIT_SEC="${KIOSK_WAIT_SEC:-30}"

export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
# labwc (Pi OS Wayland) uses wayland-0
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"

# Wait for the local service
for _ in $(seq 1 "$WAIT_SEC"); do
  if curl -fsS "$URL/api/health" >/dev/null 2>&1; then
    break
  fi
  sleep 1
done

CHROME=""
for c in chromium chromium-browser google-chrome; do
  if command -v "$c" >/dev/null 2>&1; then
    CHROME="$c"
    break
  fi
done

if [[ -z "$CHROME" ]]; then
  echo "No Chromium/Chrome found" >&2
  exit 1
fi

PROFILE_DIR="${HOME}/.config/church-youtube-monitor-kiosk"
mkdir -p "$PROFILE_DIR"

# Hide idle mouse when available
if command -v unclutter >/dev/null 2>&1; then
  pgrep -x unclutter >/dev/null || unclutter -idle 0.5 -root >/dev/null 2>&1 &
fi

# Wayland kiosk flags (match Pi labwc); URL as last arg (not --app)
exec "$CHROME" \
  --kiosk \
  --ozone-platform=wayland \
  --enable-features=UseOzonePlatform \
  --noerrdialogs \
  --disable-infobars \
  --disable-features=TranslateUI \
  --no-first-run \
  --no-default-browser-check \
  --start-fullscreen \
  --autoplay-policy=no-user-gesture-required \
  --check-for-update-interval=31536000 \
  --password-store=basic \
  --disable-session-crashed-bubble \
  --disable-restore-session-state \
  --disable-notifications \
  --user-data-dir="$PROFILE_DIR" \
  "$URL"
