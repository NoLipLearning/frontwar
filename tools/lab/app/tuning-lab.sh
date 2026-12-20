#!/bin/sh
# FrontWar Tuning Lab (Linux): run this to start; it opens in your browser. Ctrl+C stops it.
cd "$(dirname "$0")"
exec node server.mjs "$@"
