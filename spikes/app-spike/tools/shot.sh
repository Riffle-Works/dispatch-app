#!/bin/sh
# Usage: tools/shot.sh <out.png> <command...>
# Starts the command, waits for its window, screenshots that window only, and
# leaves the program to quit itself (spike binaries take SPIKE_QUIT_AFTER_MS).
out=$1; shift
"$@" &
pid=$!
WINID=${WINID:-/tmp/app-spike/winid}
for _ in $(seq 1 60); do
  set -- $("$WINID" "$pid" 2>/dev/null)
  [ -n "$1" ] && break
  sleep 0.1
done
[ -z "$1" ] && { echo "no window for pid $pid"; wait $pid; exit 1; }
sleep "${SHOT_DELAY:-1}"
screencapture -x -o -l"$1" "$out" && echo "shot $out window=$1 ${2}x${3}"
wait $pid
echo "exit=$?"
