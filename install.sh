#!/usr/bin/env bash
# One-command install for Raspberry Pi (kiosk + boot autostart).
#
# Usage (on the Pi):
#   curl -fsSL https://raw.githubusercontent.com/BadBraddA1/church-youtube-monitor/main/install.sh | bash
#
# Or from a clone:
#   ./install.sh
#
# Optional env overrides:
#   YOUTUBE_CHANNEL=https://www.youtube.com/@ArnoldCoC
#   YOUTUBE_API_KEY=   # optional
#   INSTALL_DIR=~/church-youtube-monitor
#   REPO_URL=https://github.com/BadBraddA1/church-youtube-monitor.git

set -euo pipefail

REPO_URL="${REPO_URL:-https://github.com/BadBraddA1/church-youtube-monitor.git}"
INSTALL_DIR="${INSTALL_DIR:-$HOME/church-youtube-monitor}"
CHANNEL_DEFAULT="${YOUTUBE_CHANNEL:-https://www.youtube.com/@ArnoldCoC}"
FB_DEFAULT="${FACEBOOK_PAGE_URL:-https://www.facebook.com/arnoldchurchofchrist}"
API_KEY_DEFAULT="${YOUTUBE_API_KEY:-}"
FB_TOKEN_DEFAULT="${FACEBOOK_ACCESS_TOKEN:-}"

echo "==> Church YouTube Monitor — Pi install"
echo "    Target: $INSTALL_DIR"

need_cmd() {
  command -v "$1" >/dev/null 2>&1
}

# --- clone or update ---------------------------------------------------------
if [[ -f "$INSTALL_DIR/package.json" ]]; then
  echo "==> Updating existing checkout…"
  if [[ -d "$INSTALL_DIR/.git" ]]; then
    git -C "$INSTALL_DIR" pull --ff-only || true
  fi
else
  echo "==> Cloning repo…"
  need_cmd git || { sudo apt-get update && sudo apt-get install -y git; }
  mkdir -p "$(dirname "$INSTALL_DIR")"
  git clone "$REPO_URL" "$INSTALL_DIR"
fi

cd "$INSTALL_DIR"
chmod +x scripts/*.sh install.sh 2>/dev/null || true

# --- system deps -------------------------------------------------------------
echo "==> Installing system dependencies…"
./scripts/setup-deps.sh

# Ensure Node exists (setup-deps exits if missing — install Nodesource here too)
if ! need_cmd node; then
  echo "==> Installing Node.js 20…"
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

# --- .env --------------------------------------------------------------------
if [[ ! -f .env ]]; then
  echo "==> Creating .env from example…"
  cp .env.example .env
fi

# Facebook off unless explicitly enabled
if ! grep -q '^FACEBOOK_ENABLED=' .env; then
  echo 'FACEBOOK_ENABLED=0' >> .env
fi
if [[ -n "${FACEBOOK_ENABLED:-}" ]]; then
  sed -i "s|^FACEBOOK_ENABLED=.*|FACEBOOK_ENABLED=${FACEBOOK_ENABLED}|" .env
fi

# Always ensure channel is set (preserve existing non-empty channel)
if grep -q '^YOUTUBE_CHANNEL=$' .env 2>/dev/null || ! grep -q '^YOUTUBE_CHANNEL=' .env; then
  if grep -q '^YOUTUBE_CHANNEL=' .env; then
    sed -i "s|^YOUTUBE_CHANNEL=.*|YOUTUBE_CHANNEL=${CHANNEL_DEFAULT}|" .env
  else
    echo "YOUTUBE_CHANNEL=${CHANNEL_DEFAULT}" >> .env
  fi
fi

# Apply channel from env override when provided on the install command
if [[ -n "${YOUTUBE_CHANNEL:-}" ]]; then
  if grep -q '^YOUTUBE_CHANNEL=' .env; then
    sed -i "s|^YOUTUBE_CHANNEL=.*|YOUTUBE_CHANNEL=${YOUTUBE_CHANNEL}|" .env
  else
    echo "YOUTUBE_CHANNEL=${YOUTUBE_CHANNEL}" >> .env
  fi
fi

if [[ -n "${API_KEY_DEFAULT}" ]]; then
  if grep -q '^YOUTUBE_API_KEY=' .env; then
    sed -i "s|^YOUTUBE_API_KEY=.*|YOUTUBE_API_KEY=${API_KEY_DEFAULT}|" .env
  else
    echo "YOUTUBE_API_KEY=${API_KEY_DEFAULT}" >> .env
  fi
fi

# Facebook page (always ensure present)
if ! grep -q '^FACEBOOK_PAGE_URL=' .env; then
  echo "FACEBOOK_PAGE_URL=${FB_DEFAULT}" >> .env
elif grep -q '^FACEBOOK_PAGE_URL=$' .env; then
  sed -i "s|^FACEBOOK_PAGE_URL=.*|FACEBOOK_PAGE_URL=${FB_DEFAULT}|" .env
fi
if [[ -n "${FACEBOOK_PAGE_URL:-}" ]]; then
  sed -i "s|^FACEBOOK_PAGE_URL=.*|FACEBOOK_PAGE_URL=${FACEBOOK_PAGE_URL}|" .env
fi
if [[ -n "${FB_TOKEN_DEFAULT}" ]]; then
  if grep -q '^FACEBOOK_ACCESS_TOKEN=' .env; then
    sed -i "s|^FACEBOOK_ACCESS_TOKEN=.*|FACEBOOK_ACCESS_TOKEN=${FB_TOKEN_DEFAULT}|" .env
  else
    echo "FACEBOOK_ACCESS_TOKEN=${FB_TOKEN_DEFAULT}" >> .env
  fi
fi

# --- build -------------------------------------------------------------------
echo "==> Building…"
npm ci
npm run build

# --- systemd user service (app) ----------------------------------------------
echo "==> Enabling boot services…"
USER_NAME="$(id -un)"
HOME_DIR="$HOME"

mkdir -p "$HOME_DIR/.config/systemd/user"
mkdir -p "$HOME_DIR/.config/autostart"

# App service — substitute install path in case INSTALL_DIR != ~/church-youtube-monitor
sed "s|%h/church-youtube-monitor|${INSTALL_DIR}|g" \
  deploy/church-youtube-monitor.service \
  > "$HOME_DIR/.config/systemd/user/church-youtube-monitor.service"

# Kiosk service (Chromium) — starts when a graphical session is up
cat > "$HOME_DIR/.config/systemd/user/church-youtube-kiosk.service" <<EOF
[Unit]
Description=Church YouTube Monitor Kiosk (Chromium)
After=church-youtube-monitor.service graphical-session.target
Wants=church-youtube-monitor.service

[Service]
Type=simple
Environment=DISPLAY=:0
Environment=MONITOR_URL=http://localhost:8787
ExecStart=${INSTALL_DIR}/scripts/start-kiosk.sh
Restart=on-failure
RestartSec=5

[Install]
WantedBy=default.target
EOF

sed "s|REPLACE_USER|${USER_NAME}|g; s|/home/REPLACE_USER/church-youtube-monitor|${INSTALL_DIR}|g" \
  deploy/church-monitor-kiosk.desktop \
  > "$HOME_DIR/.config/autostart/church-monitor-kiosk.desktop"

# Fix Exec path to actual install dir
sed -i "s|^Exec=.*|Exec=${INSTALL_DIR}/scripts/start-kiosk.sh|" \
  "$HOME_DIR/.config/autostart/church-monitor-kiosk.desktop"

systemctl --user daemon-reload
systemctl --user enable --now church-youtube-monitor.service
systemctl --user enable church-youtube-kiosk.service || true
# Try starting kiosk now (may fail headless — fine)
systemctl --user start church-youtube-kiosk.service 2>/dev/null || true

# Linger so user services survive reboot without an interactive login
if command -v loginctl >/dev/null 2>&1; then
  sudo loginctl enable-linger "$USER_NAME" || true
fi

# Desktop auto-login so Chromium kiosk appears on reboot (Raspberry Pi OS)
if command -v raspi-config >/dev/null 2>&1; then
  echo "==> Enabling desktop auto-login (raspi-config B4)…"
  sudo raspi-config nonint do_boot_behaviour B4 || true
fi

echo ""
echo "==> Install complete."
echo ""
echo "  App:    systemctl --user status church-youtube-monitor"
echo "  Logs:   journalctl --user -u church-youtube-monitor -f"
echo "  UI:     http://localhost:8787"
echo "  Config: ${INSTALL_DIR}/.env"
echo ""
echo "  YouTube:  $(grep '^YOUTUBE_CHANNEL=' .env | cut -d= -f2-)"
echo "  Facebook: $(grep '^FACEBOOK_PAGE_URL=' .env | cut -d= -f2-)"
echo ""
echo "Reboot to confirm kiosk autostart:"
echo "  sudo reboot"
echo ""
