#!/usr/bin/env python3
"""Fills a dev core with something to look at, through `tools/dev.sh run`:
two projects with tasks across statuses, comments and a claim, and three
terminals reporting blocked, working and nothing. For screenshots only."""
import base64, json, os, subprocess, sys

root = os.path.dirname(os.path.dirname(os.path.abspath(__file__)))
dev = os.path.join(root, "tools", "dev.sh")
base = os.environ.get("DEV_BASE", "/tmp/dispatch-app-dev")

# SEED_CORE_BIN: call the core's own CLI (`dispatch-core call`) with the caller's
# DISPATCH_CORE_HOME / DISPATCH_SESSION, for machines without a GPUI build (Linux, the cloud).
core_bin = os.environ.get("SEED_CORE_BIN")

def run(method, args):
    argv = [core_bin, "call", method, json.dumps(args)] if core_bin else [dev, "run", method, json.dumps(args), "--json"]
    out = subprocess.run(argv, capture_output=True, text=True)
    if out.returncode != 0:
        print(method, out.stdout, out.stderr, file=sys.stderr)
        return None
    return json.loads(out.stdout)

def term(name, osc):
    script = (f"printf '\\033]7501;{osc}\\007'; " if osc else "") + "sleep 3600"
    return run("terminal.run", {"argv": ["sh", "-c", script], "name": name})

msg = base64.b64encode(b"May I push to main?").decode()
term("asker", f"state=blocked:kind=question:msg={msg}")
term("builder", "state=working:progress=40:msg=" + base64.b64encode(b"Running the tests").decode())
term("shell", None)

statuses = ["backlog", "todo", "in-progress", "review", "done"]
for name in ["storefront", "billing"]:
    path = os.path.join(base, "work", name)
    os.makedirs(path, exist_ok=True)
    p = run("project.add", {"path": path, "name": name})
    if not p:
        continue
    for i, title in enumerate([
        "Checkout fails on a saved card", "Add dark mode to settings", "Retry webhooks with backoff",
        "Slow search on large catalogs", "Write the release notes", "Rate-limit the login form",
        "Move images to the CDN"]):
        t = run("task.create", {"project": p["id"], "title": title, "priority": ["urgent", "high", "medium", "low", "none"][i % 5],
                                "status": statuses[i % len(statuses)], "labels": [["bug"], ["design"], ["infra"], ["perf"], []][i % 5],
                                "body": "Seen by two customers this week.\n\n- Repro on staging\n- Check the logs"})
        if t and i == 0:
            tid = t["task"]["id"]
            run("task.comment", {"project": p["id"], "id": tid, "text": "Reproduced with a Visa test card."})
            run("task.append", {"project": p["id"], "id": tid, "kind": "finding", "entry": "The token expires before the charge."})
            run("task.claim", {"project": p["id"], "id": tid, "holder": "human:wyat", "writes": ["src/checkout/**"]})
print("seeded")
