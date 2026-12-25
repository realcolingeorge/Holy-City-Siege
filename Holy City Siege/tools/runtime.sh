#!/bin/bash
# Shared by the launchers. Finds Node.js, or downloads the official build from nodejs.org into ./runtime
# the first time (no installer, nothing system-wide). Also fetches Cloudflare's tunnel tool for online play.
export PATH="/opt/homebrew/bin:/usr/local/bin:$PATH"
[ -s "$HOME/.nvm/nvm.sh" ] && . "$HOME/.nvm/nvm.sh" >/dev/null 2>&1
RT="$(pwd)/runtime"; mkdir -p "$RT"
case "$(uname -m)" in x86_64) NARCH=x64; CFARCH=amd64 ;; *) NARCH=arm64; CFARCH=arm64 ;; esac

pause_and_fail() { echo; echo "  $1"; read -n 1 -s -r -p "  Press any key to close this window…"; return 1; }

ensure_node() {
  NODE=""
  if command -v node >/dev/null 2>&1; then
    MAJOR=$(node -p 'process.versions.node.split(".")[0]' 2>/dev/null)
    [ "${MAJOR:-0}" -ge 18 ] && NODE="$(command -v node)"
  fi
  [ -z "$NODE" ] && [ -x "$RT/node/bin/node" ] && NODE="$RT/node/bin/node"
  if [ -z "$NODE" ]; then
    echo "  First launch: downloading Node.js, the engine that runs the game server (~45 MB, one time only)…"
    BASE="https://nodejs.org/dist/latest-v22.x"
    LINE=$(curl -fsSL "$BASE/SHASUMS256.txt" | grep "darwin-$NARCH.tar.gz" | head -1)
    SUM="${LINE%% *}"; FILE="${LINE##* }"
    [ -z "$FILE" ] && { pause_and_fail "Couldn't reach nodejs.org — check the internet connection and try again."; return 1; }
    curl -fL --progress-bar "$BASE/$FILE" -o "$RT/node.tgz" || { pause_and_fail "Download failed."; return 1; }
    echo "$SUM  $RT/node.tgz" | shasum -a 256 -c - >/dev/null 2>&1 || { rm -f "$RT/node.tgz"; pause_and_fail "The download was corrupted (checksum mismatch). Try again."; return 1; }
    rm -rf "$RT/node" && mkdir -p "$RT/node" && tar -xzf "$RT/node.tgz" -C "$RT/node" --strip-components 1 && rm -f "$RT/node.tgz"
    NODE="$RT/node/bin/node"
    echo "  Node.js ready."
  fi
  export NODE
}

ensure_cloudflared() {
  if command -v cloudflared >/dev/null 2>&1; then export CLOUDFLARED="$(command -v cloudflared)"; return 0; fi
  if [ ! -x "$RT/cloudflared" ]; then
    echo "  Downloading Cloudflare Tunnel, which gives you an internet invite link (~20 MB, one time only)…"
    curl -fL --progress-bar "https://github.com/cloudflare/cloudflared/releases/latest/download/cloudflared-darwin-$CFARCH.tgz" -o "$RT/cf.tgz" \
      || { pause_and_fail "Download failed — you can still play on the same Wi-Fi with Start Game.command."; return 1; }
    tar -xzf "$RT/cf.tgz" -C "$RT" && rm -f "$RT/cf.tgz" && chmod +x "$RT/cloudflared"
  fi
  export CLOUDFLARED="$RT/cloudflared"
}
