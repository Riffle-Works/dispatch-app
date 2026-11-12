#!/bin/sh
# Runs the app against an isolated core and the sessions stub.
# Usage: tools/run.sh [debug|release] [shot.png]
# Env: SPIKE_QUIT_AFTER_MS (default 8000), STUB_INTERVAL_MS, STUB_SESSIONS (15).
set -e
profile=${1:-debug}
root=$(cd "$(dirname "$0")/.." && pwd)
export DISPATCH_CORE_HOME=${DISPATCH_CORE_HOME:-/tmp/app-spike/core-home}
export DISPATCH_SESSION=app-spike
export DISPATCH_CORE_BIN=${DISPATCH_CORE_BIN:-/tmp/app-spike/core-src/target/debug/dispatch-core}
export STUB_SOCKET=/tmp/app-spike/stub.sock
export SPIKE_QUIT_AFTER_MS=${SPIKE_QUIT_AFTER_MS:-8000}
export DISPATCH_APP_HOME=${DISPATCH_APP_HOME:-$root/app-home}
mkdir -p "$DISPATCH_CORE_HOME"
"$root/target/$profile/stub-core" "$STUB_SOCKET" "${STUB_SESSIONS:-15}" &
stub=$!
trap 'kill $stub 2>/dev/null' EXIT
sleep 0.2
if [ -n "$2" ]; then
  "$root/tools/shot.sh" "$2" "$root/target/$profile/dispatch-app"
else
  "$root/target/$profile/dispatch-app"
fi
