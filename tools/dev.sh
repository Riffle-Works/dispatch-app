#!/bin/sh
# Runs dispatch-app (the window, or any of its commands) against an isolated
# core and app folder under /tmp: never ~/.dispatch, never ~/.config.
#   tools/dev.sh            open the window
#   tools/dev.sh status     any dispatch-app command, against that window
# DEV_BASE moves the folders (default /tmp/dispatch-app-dev); DISPATCH_SESSION
# names the core's session (default app-dev); DEV_APP runs another build of
# the window, such as an app bundle's Contents/MacOS/dispatch-app (to try an
# update), instead of this checkout's.
set -eu
root=$(cd "$(dirname "$0")/.." && pwd)
base=${DEV_BASE:-/tmp/dispatch-app-dev}
DISPATCH_APP_HOME="$base/app"
DISPATCH_CORE_HOME="$base/core"
DISPATCH_SESSION=${DISPATCH_SESSION:-app-dev}
DISPATCH_CORE_BIN=${DISPATCH_CORE_BIN:-$HOME/Sites/dispatch-core/target/debug/dispatch-core}
export DISPATCH_APP_HOME DISPATCH_CORE_HOME DISPATCH_SESSION DISPATCH_CORE_BIN
mkdir -p "$DISPATCH_APP_HOME" "$DISPATCH_CORE_HOME"
exec "${DEV_APP:-$root/target/${PROFILE:-debug}/dispatch-app}" "$@"
