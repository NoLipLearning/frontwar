#!/bin/bash
# Double-click this file in Finder to run a tuning sweep on this Mac (all cores but one, no internet needed).
# The first time, macOS may ask whether to open it: right-click it, choose Open, then Open again.
cd "$(dirname "$0")/.." || exit 1

if ! command -v node >/dev/null 2>&1; then
  echo "Node.js is not installed. Get the LTS version from https://nodejs.org, install it, then double-click this file again."
  read -r -p "Press Return to close." _; exit 1
fi
if [ ! -d node_modules ]; then
  echo "First run: installing the game's tools (about a minute)..."
  npm ci --no-audit --no-fund || { read -r -p "Install failed. Press Return to close." _; exit 1; }
fi

plans=(sweeps/*.json)
echo ""
echo "Which plan should I play?"
for i in "${!plans[@]}"; do echo "  $((i + 1))) ${plans[$i]}"; done
read -r -p "Number (Return = 1): " pick
pick=${pick:-1}
plan=${plans[$((pick - 1))]}
[ -f "$plan" ] || { echo "No plan number $pick."; read -r -p "Press Return to close." _; exit 1; }

read -r -p "Smoke test with only 4 games first? (y/N): " smoke
extra=()
[[ "$smoke" == [yY]* ]] && extra=(--limit 4)

echo ""
echo "Playing $plan. You can close this window to stop; double-click again later to carry on where it stopped."
npm run sweep -- "$plan" "${extra[@]}"

name=$(node -e "console.log(JSON.parse(require('fs').readFileSync(process.argv[1],'utf8')).name)" "$plan")
dash="reports/sweeps/$name/dashboard.html"
if [ -f "$dash" ]; then
  echo "Opening the dashboard. The summary for Claude is reports/sweeps/$name/summary.md"
  open "$dash"
  open -R "reports/sweeps/$name/summary.md"
fi
read -r -p "Done. Press Return to close." _
