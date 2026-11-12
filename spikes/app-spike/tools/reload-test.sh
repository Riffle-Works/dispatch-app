#!/bin/sh
# Question 3: saves the sessions mod while the app runs, then saves a broken
# copy, then fixes it, screenshotting the window after each step.
# Writes docs/shots/step5-{a-original,b-edited,c-broken,d-fixed}.png and prints
# how long each save took to show (polling screenshots until pixels change).
set -e
root=$(cd "$(dirname "$0")/.." && pwd)
mod="$root/app-home/mods/sessions/main.js"
shots="$root/docs/shots"
STUB_INTERVAL_MS=${STUB_INTERVAL_MS:-1000000} SPIKE_QUIT_AFTER_MS=${SPIKE_QUIT_AFTER_MS:-26000} "$root/tools/run.sh" debug &
runner=$!
pid=""
for _ in $(seq 1 100); do
  pid=$(pgrep -nx dispatch-app || true)
  [ -n "$pid" ] && /tmp/app-spike/winid "$pid" >/dev/null 2>&1 && break
  sleep 0.1
done
win=$(/tmp/app-spike/winid "$pid" | cut -d' ' -f1)
echo "app pid=$pid window=$win"
sleep 2

shot() { screencapture -x -o -l"$win" "$1"; }

# Saves $2 into the mod, then screenshots every 50 ms until the window changes.
save_and_time() {
  shot /tmp/app-spike/before.png
  before=$(md5 -q /tmp/app-spike/before.png)
  printf '%s' "$2" > "$mod"
  t0=$(python3 -c 'import time;print(time.time())')
  for _ in $(seq 1 60); do
    shot /tmp/app-spike/now.png
    [ "$(md5 -q /tmp/app-spike/now.png)" != "$before" ] && break
    sleep 0.05
  done
  t1=$(python3 -c 'import time;print(time.time())')
  python3 -c "print('$1 visible-after-ms', round(($t1-$t0)*1000))"
  sleep 0.5
  shot "$shots/step5-$1.png"
}

original=$(cat "$mod")
shot "$shots/step5-a-original.png"
save_and_time b-edited "$(printf '%s' "$original" | sed 's/SESSIONS (mod,/RELOADED (mod,/; s/"#e5534b"/"#ff00ff"/')"
save_and_time c-broken "$(printf '%s\n%s' "$original" 'export const oops = ;')"
sleep 1
echo "error file:"; cat "$root/app-home/mods/sessions.error" 2>/dev/null || echo "(none)"
save_and_time d-fixed "$original"
sleep 1
[ -f "$root/app-home/mods/sessions.error" ] && echo "error file still there" || echo "error file removed"

wait "$runner" || true
