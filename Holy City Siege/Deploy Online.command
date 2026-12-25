#!/bin/bash
# Double-click to put online battles + shared all-time stats for the WEBSITE version on Cloudflare (free plan),
# then rebuild the website in ../docs. The first time, a browser window opens so you can sign in to Cloudflare.
# Run it again whenever you change the game (maps, commanders, rules, code), then push in GitHub Desktop.
cd "$(dirname "$0")"
source ./tools/runtime.sh
ensure_node || exit 1
MAJ=$("$NODE" -p 'process.versions.node.split(".")[0]' 2>/dev/null)
if [ "${MAJ:-0}" -lt 20 ]; then PATH="/usr/bin:/bin" ensure_node || exit 1; fi   # Cloudflare's tool needs Node 20+
NPX="$(dirname "$NODE")/npx"; [ -x "$NPX" ] || NPX="$(command -v npx)"
[ -z "$NPX" ] && { pause_and_fail "Couldn't find npx (it comes with Node.js)."; exit 1; }
export PATH="$(dirname "$NODE"):$PATH"
wr() { "$NPX" --yes wrangler@4 "$@"; }   # quoted: the game folder's path has spaces

echo
echo "== 1/3  Cloudflare sign-in =="
cd cloudflare
if ! wr whoami 2>/dev/null | grep -qi "logged in"; then
  echo "  A browser window will open: sign in to Cloudflare (or make a free account) and press Allow."
  wr login || { pause_and_fail "Cloudflare sign-in didn't finish. Double-click this again to retry."; exit 1; }
fi

echo
echo "== 2/3  Deploying the online server =="
LOG="$(mktemp)"
script -q "$LOG" "$NPX" --yes wrangler@4 deploy
URL=$(grep -Eo 'https://[A-Za-z0-9._-]+\.workers\.dev' "$LOG" | head -1)
rm -f "$LOG"
if [ -z "$URL" ]; then
  pause_and_fail "Cloudflare didn't report a web address (scroll up for its message). First time? Open dash.cloudflare.com → Workers & Pages once so it sets up your workers.dev address, then run this again."
  exit 1
fi
cd ..
printf '{ "api": "%s" }\n' "$URL" > cloud.json
echo "  Online server is live at $URL"

echo
echo "== 3/3  Rebuilding the website (docs folder) =="
"$NODE" tools/build-static.mjs ../docs || { pause_and_fail "Rebuilding the website failed."; exit 1; }

echo
echo "  All set. Now commit and push in GitHub Desktop; the website updates about a minute later."
read -n 1 -s -r -p "  Press any key to close this window…"
echo
