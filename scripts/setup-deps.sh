#!/usr/bin/env bash
# One-shot dependency check / install helpers for Raspberry Pi OS.
set -euo pipefail

echo "Checking Node, ffmpeg, yt-dlp…"

need_apt=()
command -v ffmpeg >/dev/null 2>&1 || need_apt+=(ffmpeg)
command -v curl >/dev/null 2>&1 || need_apt+=(curl)

if ((${#need_apt[@]})); then
  echo "Installing via apt: ${need_apt[*]}"
  sudo apt-get update
  sudo apt-get install -y "${need_apt[@]}"
fi

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js not found. Install Node 20+ (example):"
  echo "  curl -fsSL https://deb.nodesource.com/setup_20.x | sudo -E bash -"
  echo "  sudo apt-get install -y nodejs"
  exit 1
fi

if ! command -v yt-dlp >/dev/null 2>&1; then
  echo "Installing yt-dlp…"
  sudo curl -L https://github.com/yt-dlp/yt-dlp/releases/latest/download/yt-dlp -o /usr/local/bin/yt-dlp
  sudo chmod a+rx /usr/local/bin/yt-dlp
fi

if ! command -v chromium >/dev/null 2>&1 && ! command -v chromium-browser >/dev/null 2>&1; then
  echo "Installing chromium…"
  sudo apt-get install -y chromium || sudo apt-get install -y chromium-browser
fi

echo "OK — node $(node -v), ffmpeg $(ffmpeg -version | head -1), yt-dlp $(yt-dlp --version)"
