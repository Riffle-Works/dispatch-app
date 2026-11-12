#!/bin/sh
# Question 7 (and 6): release sizes, start times, memory and frame cost.
# Usage: tools/measure.sh   (after `cargo build --release -p dispatch-app -p stub-core`)
root=$(cd "$(dirname "$0")/.." && pwd)
bin="$root/target/release/dispatch-app"
echo "== sizes (bytes, stripped, thin LTO)"
for f in "$bin" "$root/target/release/stub-core" "$root/spikes/thin-mods/target/release/thin-mods" "$root/spikes/window-gpui-pre/target/release/window-gpui-pre"; do
  [ -f "$f" ] && printf '%10d  %s\n' "$(stat -f %z "$f")" "${f#$root/}"
done
echo "== linked libraries"
otool -L "$bin" | tail -n +2 | awk '{print $1}' | sed 's|.*/||' | tr '\n' ' '; echo

echo "== start: process start to window open and to first frame, 5 runs (mod + terminal)"
for i in 1 2 3 4 5; do
  SPIKE_QUIT_AFTER_MS=2000 "$root/tools/run.sh" release 2>/dev/null | grep -E "window-open-ms|first-frame-ms|panel-mount-ms" | tr '\n' ' '; echo
done

echo "== 15 sessions at 60 Hz, mod list + terminal, 10 s"
STUB_INTERVAL_MS=16 SPIKE_QUIT_AFTER_MS=10000 "$root/tools/run.sh" release 2>/dev/null &
runner=$!
sleep 7
pid=$(pgrep -nx dispatch-app)
ps -o rss=,%cpu= -p "$pid" | awk '{printf "rss_mb=%.0f cpu_pct=%s\n", $1/1024, $2}'
wait $runner

echo "== same, native Rust list instead of the mod"
SPIKE_NATIVE=1 STUB_INTERVAL_MS=16 SPIKE_QUIT_AFTER_MS=8000 "$root/tools/run.sh" release 2>/dev/null | grep '^frames' | tail -2

echo "== 150 sessions at 60 Hz through the mod"
STUB_SESSIONS=150 STUB_INTERVAL_MS=16 SPIKE_QUIT_AFTER_MS=8000 "$root/tools/run.sh" release 2>/dev/null | grep '^frames' | tail -2

echo "== idle: nothing changing, 8 s"
STUB_INTERVAL_MS=1000000 SPIKE_QUIT_AFTER_MS=8000 "$root/tools/run.sh" release 2>/dev/null &
runner=$!
sleep 6
pid=$(pgrep -nx dispatch-app)
ps -o rss=,%cpu= -p "$pid" | awk '{printf "idle rss_mb=%.0f cpu_pct=%s\n", $1/1024, $2}'
wait $runner
