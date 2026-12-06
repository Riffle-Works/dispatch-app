#!/bin/sh
# Screenshots of the window, for a panel's PR: each panel in light and dark,
# against a scratch core (never your real one).
#
#   web/scripts/shot.sh <panel> [out dir]       e.g. web/scripts/shot.sh board docs/shots/board
#
# Uses the debug build (cargo build in web/src-tauri, with `pnpm dev` running)
# unless DISPATCH_EXE names another. The scratch core is $DEV_BASE/core
# (default /private/tmp/dwx), session `spike`; seed it with `tools/seed.py`
# (DEV_BASE set) first. DISPATCH_BOARD and other launch options pass through.
set -eu
here=$(cd "$(dirname "$0")" && pwd)
panel=${1:?which panel}
out=${2:-$here/../../docs/shots/$panel}
base=${DEV_BASE:-/private/tmp/dwx}
exe=${DISPATCH_EXE:-$here/../src-tauri/target/debug/dispatch-app}
winid=$base/.winid
[ -x "$winid" ] || swiftc -O "$here/winid.swift" -o "$winid"
mkdir -p "$out"
export DISPATCH_CORE_HOME=$base/core DISPATCH_SESSION=${DISPATCH_SESSION:-spike} DISPATCH_APP_HOME=$base/webapp DISPATCH_TIMING=1
for theme in light dark; do
  DISPATCH_VIEW=$panel DISPATCH_THEME=$theme "$exe" >"$base/shot.log" 2>&1 &
  pid=$!
  i=0
  until "$winid" "$pid" >/dev/null 2>&1; do
    i=$((i + 1)); [ $i -lt 400 ] || { kill $pid; echo "no window" >&2; exit 1; }
    sleep 0.05
  done
  # A window behind others draws nothing: bring it forward first.
  osascript -e "tell application \"System Events\" to set frontmost of (first process whose unix id is $pid) to true" >/dev/null
  sleep "${WAIT:-2}"
  screencapture -x -o -l"$("$winid" "$pid")" "$out/$panel-$theme.png"
  sips -Z 1708 "$out/$panel-$theme.png" >/dev/null
  kill $pid; wait $pid 2>/dev/null || true
  grep 'interactive at' "$base/shot.log" || true
  echo "$out/$panel-$theme.png"
done
