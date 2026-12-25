#!/bin/bash
# Double-click to play: local battles on this computer, plus online games with anyone on the same Wi-Fi.
# Keep this window open while you play.
cd "$(dirname "$0")"
source ./tools/runtime.sh
ensure_node || exit 1
(sleep 1.5; open "http://localhost:4280") &
"$NODE" server/server.js
