# Security policy

## Supported versions

This project is pre-1.0. **Only the `main` branch is supported.** Older commits and unreleased branches do not receive security fixes.

## Reporting a vulnerability

Please report suspected vulnerabilities to **Hello@Braddcorp.com**. Do not open a public issue for an unpatched vulnerability. Include steps to reproduce and the affected version, and never include real secrets in a report. We aim to acknowledge reports within 7 days (best effort).

## Threat model (summary)

Church YouTube Monitor is a kiosk on your LAN. It pulls public (or token-authorized) live status, chat, and audio from YouTube and optionally Facebook.

- A YouTube Data API key and a Facebook Page access token, if you set them, can read data those APIs allow. Treat them as secrets.
- The kiosk UI is intended for a TV on site, not as a hardened public website.

## What this project does

- Channel and page URLs come from environment variables (`YOUTUBE_CHANNEL`, `FACEBOOK_PAGE_URL`). There is no branded default channel in the code.
- `install.sh` will not overwrite a non-empty `YOUTUBE_CHANNEL` already in `.env`.
- Optional API keys live in `.env` only. Public YouTube chat uses the InnerTube key scraped from the watch page; the project does not ship a baked-in Google API key.

## What it does NOT do

- It does not authenticate viewers of the kiosk. Anyone who can open `http://localhost:8787` (or the Pi on your LAN) can see live status and chat that the process can see.
- Facebook live detection and comments are best-effort without a Page token.
- It is not a content filter; chat is shown as the platforms return it.

## Operator hygiene and hardening

- Never commit `.env`, `YOUTUBE_API_KEY`, or `FACEBOOK_ACCESS_TOKEN`. Keep `.env` off shared screen recordings when possible.
- Restrict the kiosk port to localhost or the booth VLAN. Do not port-forward it.
- Use a least-privilege YouTube Data API key (HTTP referrer or IP restrictions in Google Cloud) if you enable one.
- If a Page token may have leaked, revoke it in Meta and issue a new one.
- Run a secret scanner (gitleaks or trufflehog) over your fork before publishing it.
