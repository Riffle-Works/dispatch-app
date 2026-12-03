#!/usr/bin/env python3
"""Measures a Dispatch window against an already-running test core: cold start
(process start to its window on screen, and for the web build to its first
frame with the core's data) and idle memory (physical footprint of the app,
plus the WebKit processes it started, after it sits idle).

  measure.py gpui <path to dispatch-app> [runs]
  measure.py web  <path to dispatch-web> [runs]

Uses DISPATCH_CORE_HOME and DISPATCH_SESSION from the environment and its own
app folder under /private/tmp/dwx, so it never touches a real one. `winid` is
a 15-line Swift helper (CGWindowListCopyWindowInfo) passed as WINID."""
import os, re, subprocess, sys, time, statistics

kind, exe = sys.argv[1], sys.argv[2]
runs = int(sys.argv[3]) if len(sys.argv) > 3 else 5
winid = os.environ["WINID"]
env = dict(os.environ, DISPATCH_APP_HOME=f"/private/tmp/dwx/bench-{kind}", DISPATCH_WEB_VIEW="overseer")


def webkit_pids():
    out = subprocess.run(["ps", "-axo", "pid=,comm="], capture_output=True, text=True).stdout
    return {int(l.split()[0]) for l in out.splitlines() if "WebKit" in l or "WebContent" in l}


def footprint(pids):
    total = 0.0
    for pid in pids:
        out = subprocess.run(["footprint", str(pid)], capture_output=True, text=True).stdout
        m = re.search(r"Footprint: ([\d.]+) (KB|MB|GB)", out)
        if m:
            total += float(m.group(1)) * {"KB": 1 / 1024, "MB": 1, "GB": 1024}[m.group(2)]
    return total


starts, datas, mems = [], [], []
for i in range(runs + 1):  # the first run is a warm-up: it writes the app folder
    before = webkit_pids()
    t0 = time.perf_counter()
    p = subprocess.Popen([exe], env=env, stdout=subprocess.PIPE, stderr=subprocess.PIPE, text=True)
    while subprocess.run([winid, str(p.pid)], capture_output=True).returncode != 0:
        time.sleep(0.005)
        if time.perf_counter() - t0 > 30:
            break
    window_ms = (time.perf_counter() - t0) * 1000
    # A window behind others gets no frames (macOS occlusion): raise it, as a click would.
    subprocess.run(["osascript", "-e", f'tell application "System Events" to set frontmost of (first process whose unix id is {p.pid}) to true'], capture_output=True)
    time.sleep(15 if i == runs else 4)
    mine = [p.pid]
    if kind == "web":
        mine += sorted(webkit_pids() - before)
    mem = footprint(mine) if i == runs else None
    p.terminate()
    try:
        out, err = p.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        p.kill()
        out, err = p.communicate()
    err = (out or "") + (err or "")
    m = re.search(r"first frame with the core data at (\d+) ms", err or "")
    if i == 0:
        print(f"warm-up: window {window_ms:.0f} ms")
        continue
    starts.append(window_ms)
    if m:
        datas.append(int(m.group(1)))
    print(f"run {i}: window on screen {window_ms:.0f} ms" + (f", first frame with data {m.group(1)} ms" if m else ""))
    if mem is not None:
        mems.append(mem)
        print(f"idle footprint after 15 s: {mem:.0f} MB over {len(mine)} processes")
    time.sleep(1)

print(f"{kind}: window median {statistics.median(starts):.0f} ms (min {min(starts):.0f}, max {max(starts):.0f})")
if datas:
    print(f"{kind}: first data frame median {statistics.median(datas):.0f} ms")
