#!/usr/bin/env bash
set -euo pipefail
URL="${MONITOR_URL:-http://127.0.0.1:8787}"
WAIT_SEC="${KIOSK_WAIT_SEC:-45}"
export XDG_RUNTIME_DIR="${XDG_RUNTIME_DIR:-/run/user/$(id -u)}"
export WAYLAND_DISPLAY="${WAYLAND_DISPLAY:-wayland-0}"

for _ in $(seq 1 "$WAIT_SEC"); do
  if curl -fsS "$URL/api/health" >/dev/null 2>&1; then break; fi
  sleep 1
done

if [[ -x /usr/lib/chromium/chromium ]]; then
  CHROME=/usr/lib/chromium/chromium
elif command -v chromium >/dev/null; then
  CHROME=$(command -v chromium)
else
  echo "No Chromium" >&2
  exit 1
fi

PROFILE_DIR="${HOME}/.config/church-youtube-monitor-kiosk"
mkdir -p "$PROFILE_DIR"
rm -f "$PROFILE_DIR"/SingletonLock "$PROFILE_DIR"/SingletonSocket "$PROFILE_DIR"/SingletonCookie || true

exec "$CHROME" \
  --kiosk \
  --ozone-platform=wayland \
  --enable-features=UseOzonePlatform \
  --disable-features=TranslateUI \
  --noerrdialogs \
  --disable-infobars \
  --no-first-run \
  --no-default-browser-check \
  --start-fullscreen \
  --autoplay-policy=no-user-gesture-required \
  --check-for-update-interval=31536000 \
  --password-store=basic \
  --use-mock-keyring \
  --disable-session-crashed-bubble \
  --disable-restore-session-state \
  --disable-notifications \
  --disable-extensions \
  --disable-background-networking \
  --disable-sync \
  --disable-dev-shm-usage \
  --user-data-dir="$PROFILE_DIR" \
  "$URL"
