#!/usr/bin/env bash
# Install user systemd service + desktop autostart for Pi kiosk.
set -euo pipefail

ROOT="$(cd "$(dirname "$0")/.." && pwd)"
USER_NAME="$(id -un)"
HOME_DIR="$HOME"

echo "Installing from $ROOT as $USER_NAME"

if [[ ! -f "$ROOT/dist/index.js" ]]; then
  echo "Building…"
  (cd "$ROOT" && npm ci && npm run build)
fi

if [[ ! -f "$ROOT/.env" ]]; then
  echo "Note: no .env yet — copy .env.example to .env before expecting LIVE status."
fi

mkdir -p "$HOME_DIR/.config/systemd/user"
mkdir -p "$HOME_DIR/.config/autostart"

cp "$ROOT/deploy/church-youtube-monitor.service" \
  "$HOME_DIR/.config/systemd/user/church-youtube-monitor.service"

sed "s|REPLACE_USER|$USER_NAME|g" \
  "$ROOT/deploy/church-monitor-kiosk.desktop" \
  > "$HOME_DIR/.config/autostart/church-monitor-kiosk.desktop"

chmod +x "$ROOT/scripts/"*.sh

systemctl --user daemon-reload
systemctl --user enable --now church-youtube-monitor.service

if command -v loginctl >/dev/null 2>&1; then
  sudo loginctl enable-linger "$USER_NAME" || true
fi

echo ""
echo "Service installed and started."
echo "  systemctl --user status church-youtube-monitor"
echo "  journalctl --user -u church-youtube-monitor -f"
echo ""
echo "Kiosk opens Chromium on next graphical login."
echo "Test now: $ROOT/scripts/start-kiosk.sh"
echo ""
echo "Set YOUTUBE_CHANNEL + YOUTUBE_API_KEY in $ROOT/.env then:"
echo "  systemctl --user restart church-youtube-monitor"
