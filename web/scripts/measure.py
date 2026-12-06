#!/usr/bin/env python3
"""Measures a Dispatch window against an already-running scratch core: cold
start, idle CPU and idle memory. The budgets (PORTING.md): interactive in under
1 s, about 0% CPU when nothing changes.

  measure.py web  <the Tauri dispatch-app> [runs]
  measure.py gpui <the GPUI dispatch-app> [runs]

For each run: process start to its window on screen, and for the Tauri window
its start-up timeline (`DISPATCH_TIMING`, counted from this script's clock via
`DISPATCH_T0`): main, setup, page load, script, snapshot, interactive. The last
run then sits idle: CPU over 10 s (the app and the WebKit processes it
started) and physical footprint after.

Uses DISPATCH_CORE_HOME and DISPATCH_SESSION from the environment and its own
app folder under /private/tmp/dwx, so it never touches a real one. Say so if
the load average is high: every number here moves with it."""
import os, re, statistics, subprocess, sys, time

kind, exe = sys.argv[1], sys.argv[2]
runs = int(sys.argv[3]) if len(sys.argv) > 3 else 5
here = os.path.dirname(os.path.abspath(__file__))
winid = os.environ.get("WINID", "/private/tmp/dwx/.winid")
if not os.access(winid, os.X_OK):
    subprocess.run(["swiftc", "-O", os.path.join(here, "winid.swift"), "-o", winid], check=True)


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


def cpu_seconds(pids):
    """Total CPU time of the processes, from ps (h:mm:ss.cc or m:ss.cc)."""
    out = subprocess.run(["ps", "-o", "time=", "-p", ",".join(map(str, pids))], capture_output=True, text=True).stdout
    total = 0.0
    for t in out.split():
        parts = [float(x) for x in t.split(":")]
        while len(parts) < 3:
            parts.insert(0, 0.0)
        total += parts[0] * 3600 + parts[1] * 60 + parts[2]
    return total


def load():
    return subprocess.run(["sysctl", "-n", "vm.loadavg"], capture_output=True, text=True).stdout.split()[1]


print(f"{kind}: load average {load()} at start")
starts, actives = [], []
for i in range(runs + 1):  # the first run is a warm-up: it writes the app folder
    before = webkit_pids()
    env = dict(os.environ, DISPATCH_APP_HOME=f"/private/tmp/dwx/bench-{kind}", DISPATCH_VIEW="overseer",
               DISPATCH_TIMING="1", DISPATCH_T0=str(int(time.time() * 1000)))
    t0 = time.perf_counter()
    p = subprocess.Popen([exe], env=env, stdout=subprocess.PIPE, stderr=subprocess.STDOUT, text=True)
    while subprocess.run([winid, str(p.pid)], capture_output=True).returncode != 0:
        time.sleep(0.005)
        if time.perf_counter() - t0 > 30:
            break
    window_ms = (time.perf_counter() - t0) * 1000
    # A window behind others gets no frames (macOS occlusion): raise it, as a click would.
    subprocess.run(["osascript", "-e", f'tell application "System Events" to set frontmost of (first process whose unix id is {p.pid}) to true'], capture_output=True)
    last = i == runs
    time.sleep(5 if last else 3)
    mine = [p.pid] + (sorted(webkit_pids() - before) if kind == "web" else [])
    if last:
        c0 = cpu_seconds(mine)
        time.sleep(10)
        cpu = (cpu_seconds(mine) - c0) / 10 * 100
        mem = footprint(mine)
    p.terminate()
    try:
        out, _ = p.communicate(timeout=10)
    except subprocess.TimeoutExpired:
        p.kill()
        out, _ = p.communicate()
    marks = re.findall(r"dispatch-app: (.+?) at (\d+) ms after process start", out or "")
    timeline = " · ".join(f"{w} {ms}" for w, ms in marks)
    active = next((int(ms) for w, ms in marks if w == "interactive"), None)
    if i == 0:
        print(f"warm-up: window {window_ms:.0f} ms")
        continue
    starts.append(window_ms)
    if active is not None:
        actives.append(active)
    print(f"run {i}: window on screen {window_ms:.0f} ms" + (f" | {timeline}" if timeline else ""))
    if last:
        print(f"idle: {cpu:.1f}% CPU over 10 s, footprint {mem:.0f} MB, {len(mine)} processes")
    time.sleep(1)

print(f"{kind}: window on screen median {statistics.median(starts):.0f} ms (min {min(starts):.0f}, max {max(starts):.0f})")
if actives:
    print(f"{kind}: interactive median {statistics.median(actives):.0f} ms (min {min(actives)}, max {max(actives)})")
print(f"{kind}: load average {load()} at end")
