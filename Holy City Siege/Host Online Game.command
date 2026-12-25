#!/bin/bash
# Double-click to host an online war room that friends in other houses can join from any browser.
# It opens a free Cloudflare quick tunnel and prints an internet invite link. Keep this window open while you play.
cd "$(dirname "$0")"
source ./tools/runtime.sh
ensure_node || exit 1
ensure_cloudflared || exit 1
(sleep 2; open "http://localhost:4280/?online=host") &
"$NODE" server/server.js --online
