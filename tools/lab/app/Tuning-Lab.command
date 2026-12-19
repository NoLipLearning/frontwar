#!/bin/sh
# FrontWar Tuning Lab (Mac): double-click to start. It opens in your browser; keep this window open
# while games are playing, and close it to stop (finished games are kept; Resume carries on).
cd "$(dirname "$0")"
if ! command -v node >/dev/null 2>&1; then
  for p in /usr/local/bin /opt/homebrew/bin "$HOME/.volta/bin"; do [ -x "$p/node" ] && PATH="$p:$PATH"; done
fi
if ! command -v node >/dev/null 2>&1; then
  printf 'Node.js is not installed. Download the LTS version from https://nodejs.org, install it, then double-click this again.\nPress Return to close.'
  read -r _
  exit 1
fi
node server.mjs "$@"
status=$?
if [ "$status" -ne 0 ]; then
  printf '\nThe Tuning Lab stopped with code %s. Press Return to close.' "$status"
  read -r _
fi
exit "$status"
