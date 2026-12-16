#!/bin/sh
cd "$(dirname "$0")"
node menu.mjs
status=$?
if [ "$status" -ne 0 ]; then
  printf '\nRunner exited with code %s. Press Return to close.' "$status"
  read -r _
fi
exit "$status"
