#!/bin/bash
# FrontWar Tuning Lab for Mac: the program inside "FrontWar Tuning Lab.app".
# It copies the lab's program files to ~/Documents/FrontWar Tuning Lab (your runs stay there between
# versions), starts the lab in the background with the Node.js bundled in the app, and opens the page.
# If the lab is already running it only opens the page. Close it with "Close the lab" on the page.
R="$(cd "$(dirname "$0")/../Resources" && pwd)"
LAB="$HOME/Documents/FrontWar Tuning Lab"
for port in 4317 4318 4319 4320; do
  if /usr/bin/curl -s -m 2 "http://127.0.0.1:$port/api/info" | /usr/bin/grep -q '"cores"'; then
    /usr/bin/open "http://127.0.0.1:$port/"; exit 0
  fi
done
mkdir -p "$LAB"
/bin/cp -R "$R/lab/." "$LAB/"
case "$(/usr/bin/uname -m)" in arm64) NODE="$R/node/arm64/node" ;; *) NODE="$R/node/x86_64/node" ;; esac
[ -x "$NODE" ] || NODE="$(command -v node || echo /usr/local/bin/node)"
cd "$LAB" || exit 1
# caffeinate keeps the Mac awake (no idle or system sleep) for as long as the lab runs, so an overnight study is not paused.
if [ -x /usr/bin/caffeinate ]; then nohup /usr/bin/caffeinate -ims "$NODE" "$LAB/server.mjs" --dir "$LAB" > "$LAB/lab-log.txt" 2>&1 &
else nohup "$NODE" "$LAB/server.mjs" --dir "$LAB" > "$LAB/lab-log.txt" 2>&1 &
fi
exit 0
