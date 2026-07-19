#!/usr/bin/env bash
# Install Node, ffmpeg, yt-dlp, chromium on Raspberry Pi OS.
set -euo pipefail

echo "Checking Node, ffmpeg, yt-dlp, curl, git…"

sudo apt-get update
need_apt=(curl git ca-certificates)
command -v ffmpeg >/dev/null 2>&1 || need_apt+=(ffmpeg)

echo "Installing via apt: ${need_apt[*]}"
sudo apt-get install -y "${need_apt[@]}"

if ! command -v node >/dev/null 2>&1 || ! node -e 'process.exit(Number(process.versions.node.split(".")[0]) >= 20 ? 0 : 1)' 2>/dev/null; then
  echo "Installing Node.js 20…"
  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -
  sudo apt-get install -y nodejs
fi

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "Installing yt-dlp…"
  sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
  sudo chmod a+rx /usr/local/bin/yt-dlp
fi

if ! command -v chromium >/dev/null 2>&1 && ! command -v chromium-browser >/dev/null 2>&1; then
  echo "Installing chromium…"
  sudo apt-get install -y chromium 2>/dev/null || sudo apt-get install -y chromium-browser
fi

echo "OK — node $(node -v), ffmpeg $(ffmpeg -version 2>/dev/null | head -1), yt-dlp $(yt-dlp --version 2>/dev/null)"
