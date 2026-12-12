#!/bin/sh
# Dev only: a scratch core, seeded, plus the web UI in a plain browser, with no
# Tauri window. For Linux and cloud sessions; see docs/cloud-preflight.md.
#   web/scripts/cloud-dev.sh            start core + seed + dev-bridge (:5180) + vite (:5179)
#   node web/scripts/shots.cjs <dir>    then take screenshots with Playwright
# CORE_BIN: the core program (default ../dispatch-core/target/debug/dispatch-core).
# BASE: where everything scratch lives (default /tmp/dispatch-web-dev). Never your real core.
# WEB_PORT, DISPATCH_BRIDGE_PORT: the UI's and the bridge's ports (5179, 5180).
set -eu
web=$(cd "$(dirname "$0")/.." && pwd)
root=$(dirname "$web")
BASE=${BASE:-/tmp/dispatch-web-dev}
export DISPATCH_CORE_BIN=${CORE_BIN:-$(dirname "$root")/dispatch-core/target/debug/dispatch-core}
export DISPATCH_CORE_HOME="$BASE/core" DISPATCH_APP_HOME="$BASE/app" DISPATCH_SESSION=${DISPATCH_SESSION:-web-dev}
mkdir -p "$DISPATCH_CORE_HOME" "$DISPATCH_APP_HOME"
[ -x "$DISPATCH_CORE_BIN" ] || { echo "no core at $DISPATCH_CORE_BIN: cargo build -p dispatch-core in dispatch-core" >&2; exit 1; }

# Seed once per BASE (any core call starts the core).
if [ ! -e "$BASE/.seeded" ]; then
  SEED_CORE_BIN=$DISPATCH_CORE_BIN DEV_BASE=$BASE python3 "$root/tools/seed.py" && touch "$BASE/.seeded"
fi

(cd "$web/dev-bridge" && cargo build -q)
"$web/dev-bridge/target/debug/dispatch-dev-bridge" > "$BASE/bridge.log" 2>&1 &
cd "$web"
VITE_DISPATCH_BRIDGE=http://127.0.0.1:${DISPATCH_BRIDGE_PORT:-5180} pnpm exec vite --host 127.0.0.1 --port "${WEB_PORT:-5179}" > "$BASE/vite.log" 2>&1 &
sleep 2
echo "core $DISPATCH_SESSION in $DISPATCH_CORE_HOME; bridge :${DISPATCH_BRIDGE_PORT:-5180}; UI http://127.0.0.1:${WEB_PORT:-5179}/?view=board"
echo "logs: $BASE/bridge.log $BASE/vite.log; stop: pkill -f dispatch-dev-bridge; pkill -f vite; $DISPATCH_CORE_BIN core stop"
