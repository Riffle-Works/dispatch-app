#!/usr/bin/env python3
"""Fills a scratch core with something to look at and to measure, straight
through `dispatch-core call` (no window needed). Never point it at your real
core: it refuses unless DISPATCH_CORE_HOME is under /private/tmp or /tmp.

  DISPATCH_CORE_HOME=/private/tmp/dwx/core DISPATCH_SESSION=spike \\
  DISPATCH_CORE_BIN=~/Applications/Dispatch.app/Contents/MacOS/dispatch-core \\
  web/scripts/seed.py [--perf N] [--overseer]

Makes `storefront` and `billing` (7 tasks each across statuses, a comment, a
finding and a claim), three terminals (blocked, working, quiet), and with
--perf a `perf` project of N tasks (default 1,000) for the scroll and
interaction budgets. --overseer plays a short Overseer conversation with the
core's fake agent (dispatch-core's target/debug/dispatch-fake-agent): no model
is called and nothing costs money."""
import base64, json, os, subprocess, sys, time
from concurrent.futures import ThreadPoolExecutor

home = os.environ.get("DISPATCH_CORE_HOME", "")
if not (home.startswith("/private/tmp/") or home.startswith("/tmp/")):
    sys.exit("seed.py: set DISPATCH_CORE_HOME to a scratch folder under /private/tmp")
core = os.path.expanduser(os.environ.get("DISPATCH_CORE_BIN", "dispatch-core"))
base = os.path.dirname(home)
args = sys.argv[1:]


def call(method, params, quiet=False):
    out = subprocess.run([core, "call", method, json.dumps(params), "--json"], capture_output=True, text=True)
    if out.returncode != 0:
        if not quiet:
            print(method, out.stdout.strip(), out.stderr.strip(), file=sys.stderr)
        return None
    return json.loads(out.stdout or "null")


def term(name, osc):
    script = (f"printf '\\033]7501;{osc}\\007'; " if osc else "") + "sleep 3600"
    return call("terminal.run", {"argv": ["sh", "-c", script], "name": name})


def project(name):
    path = os.path.join(base, "work", name)
    os.makedirs(path, exist_ok=True)
    existing = (call("project.list", {}) or {}).get("projects", [])
    for p in existing:
        if p.get("name") == name:
            return p
    return call("project.add", {"path": path, "name": name})


STATUSES = ["backlog", "todo", "in-progress", "review", "done"]
PRIORITIES = ["urgent", "high", "medium", "low", "none"]
LABELS = [["bug"], ["design"], ["infra"], ["perf"], []]

msg = base64.b64encode(b"May I push to main?").decode()
term("asker", f"state=blocked:kind=question:msg={msg}")
term("builder", "state=working:progress=40:msg=" + base64.b64encode(b"Running the tests").decode())
term("shell", None)

for name in ["storefront", "billing"]:
    p = project(name)
    if not p:
        continue
    titles = ["Checkout fails on a saved card", "Add dark mode to settings", "Retry webhooks with backoff",
              "Slow search on large catalogs", "Write the release notes", "Rate-limit the login form",
              "Move images to the CDN"]
    for i, title in enumerate(titles):
        t = call("task.create", {"project": p["id"], "title": title, "priority": PRIORITIES[i % 5],
                                 "status": STATUSES[i % 5], "labels": LABELS[i % 5],
                                 "body": "Seen by two customers this week.\n\n- Repro on staging\n- Check the logs"})
        if t and i == 0:
            tid = t["task"]["id"]
            call("task.comment", {"project": p["id"], "id": tid, "text": "Reproduced with a Visa test card."})
            call("task.append", {"project": p["id"], "id": tid, "kind": "finding", "entry": "The token expires before the charge."})
            call("task.claim", {"project": p["id"], "id": tid, "holder": "human:wyat", "writes": ["src/checkout/**"]})

if "--perf" in args:
    i = args.index("--perf")
    n = int(args[i + 1]) if i + 1 < len(args) and args[i + 1].isdigit() else 1000
    p = project("perf")
    verbs = ["Fix", "Add", "Move", "Retry", "Speed up", "Rename", "Document", "Remove", "Test", "Cache"]
    things = ["checkout", "search", "webhooks", "login form", "CDN images", "release notes", "billing page",
              "settings", "API keys", "exports"]
    rows = [{"project": p["id"], "title": f"{verbs[k % 10]} {things[(k // 10) % 10]} #{k + 1}",
             "status": STATUSES[k % 5], "priority": PRIORITIES[(k // 5) % 5], "labels": LABELS[k % 5]}
            for k in range(n)]
    with ThreadPoolExecutor(8) as ex:
        list(ex.map(lambda r: call("task.create", r), rows))
    print(f"perf: {n} tasks")

if "--overseer" in args:
    fake = os.path.expanduser("~/Sites/dispatch-core/target/debug/dispatch-fake-agent")
    script = os.path.join(base, "fake-overseer.json")
    json.dump({
        "when": [
            {"contains": "What needs me", "steps": [{"say": (
                "Two things need you, and one is close to landing.\n\n"
                "1. **Checkout fails on a saved card** (storefront) is urgent and claimed by you. The token "
                "expires before the charge, so the retry never lands.\n"
                "2. **Slow search on large catalogs** is *in review* in both projects.\n\n"
                "The `asker` terminal is blocked on a question: *May I push to main?*")}]},
            {"contains": "release", "steps": [
                {"say": "The release waits on one fix: **Checkout fails on a saved card**. I'll add a task for it."},
                {"mcp": "overseer_create_task", "arguments": {"project": project("storefront")["id"],
                 "title": "Refresh the saved-card token before charging", "priority": "urgent", "labels": ["bug"],
                 "why": "Unblocks the release: the token expires before the charge."}},
                {"say": "Done: it's in **Ready** on the storefront board."}]},
        ],
        "work": [{"say": "Done."}],
    }, open(script, "w"))
    c = call("overseer.open", {"agent": "claude", "program": fake, "model": "claude-opus-5-5",
                               "env": {"DISPATCH_FAKE_SCRIPT": script}})
    if c:
        for text in ["What needs me?", "What blocks the release? Fix it if you can."]:
            call("overseer.say", {"text": text, "conversation": c["id"]})
            time.sleep(6)
print("seeded")
