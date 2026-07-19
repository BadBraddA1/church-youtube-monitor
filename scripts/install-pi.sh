#!/usr/bin/env bash
# Install / refresh user systemd + desktop autostart (used by install.sh and updates).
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
  cp "$ROOT/.env.example" "$ROOT/.env"
  echo "Created .env — edit YOUTUBE_CHANNEL if needed."
fi

mkdir -p "$HOME_DIR/.config/systemd/user"
mkdir -p "$HOME_DIR/.config/autostart"

sed "s|%h/church-youtube-monitor|${ROOT}|g" \
  "$ROOT/deploy/church-youtube-monitor.service" \
  > "$HOME_DIR/.config/systemd/user/church-youtube-monitor.service"

cat > "$HOME_DIR/.config/systemd/user/church-youtube-kiosk.service" <<EOF
[Unit]
Description=Church YouTube Monitor Kiosk (Chromium)
After=church-youtube-monitor.service graphical-session.target
Wants=church-youtube-monitor.service

[Service]
Type=simple
Environment=DISPLAY=:0
Environment=MONITOR_URL=http://localhost:8787
ExecStart=${ROOT}/scripts/start-kiosk.sh
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF

sed "s|REPLACE_USER|${USER_NAME}|g" \
  "$ROOT/deploy/church-monitor-kiosk.desktop" \
  > "$HOME_DIR/.config/autostart/church-monitor-kiosk.desktop"
sed -i "s|^Exec=.*|Exec=${ROOT}/scripts/start-kiosk.sh|" \
  "$HOME_DIR/.config/autostart/church-monitor-kiosk.desktop" 2>/dev/null \
  || sed -i '' "s|^Exec=.*|Exec=${ROOT}/scripts/start-kiosk.sh|" \
  "$HOME_DIR/.config/autostart/church-monitor-kiosk.desktop"

chmod +x "$ROOT/scripts/"*.sh "$ROOT/install.sh"

systemctl --user daemon-reload
systemctl --user enable --now church-youtube-monitor.service
systemctl --user enable church-youtube-kiosk.service || true

if command -v loginctl >/dev/null 2>&1; then
  sudo loginctl enable-linger "$USER_NAME" || true
fi

echo ""
echo "Service installed and started."
echo "  systemctl --user status church-youtube-monitor"
echo "  journalctl --user -u church-youtube-monitor -f"
echo ""
echo "Edit ${ROOT}/.env then: systemctl --user restart church-youtube-monitor"
echo "Reboot to verify kiosk autostart."
