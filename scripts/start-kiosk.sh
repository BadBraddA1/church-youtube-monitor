#!/usr/bin/env bash
# Autostart Chromium in kiosk mode pointing at the local monitor UI.
set -euo pipefail

URL="${MONITOR_URL:-http://localhost:8787}"
WAIT_SEC="${KIOSK_WAIT_SEC:-20}"

# Disable blanking on X11 / labwc where possible
if command -v xset >/dev/null 2>&1; then
  export DISPLAY="${DISPLAY:-:0}"
  xset s off || true
  xset -dpms || true
  xset s noblank || true
fi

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

# Fresh profile avoids “restore pages” dialogs after power loss
PROFILE_DIR="${HOME}/.config/church-youtube-monitor-kiosk"
mkdir -p "$PROFILE_DIR"

exec "$CHROME" \
  --kiosk \
  --app="$URL" \
  --user-data-dir="$PROFILE_DIR" \
  --noerrdialogs \
  --disable-infobars \
  --disable-session-crashed-bubble \
  --check-for-update-interval=31536000 \
  --autoplay-policy=no-user-gesture-required
