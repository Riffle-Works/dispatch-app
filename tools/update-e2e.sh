#!/bin/sh
# The app updating itself, end to end: an installed 1.0.1 bundle, a live run parked at a gate,
# a file:// releases list offering 1.0.2. Install the update from the window;
# then the run must still be live, its holder the same process, and answering
# its gate must carry it to `ready`.
#
#   tools/update-e2e.sh OLD_APP_BIN NEW_APP_BIN
#
# OLD_APP_BIN is a dispatch-app built at version 1.0.1, NEW_APP_BIN one built
# at 1.0.2 (bump [workspace.package] version, build, copy, put it back). Both
# are wrapped in bundles signed with Dispatch's Developer ID, which must be in
# the login keychain. Everything lives under /tmp/dispatch-update-e2e; the
# core is ~/Sites/dispatch-core's debug build (with dispatch-fake-agent).
set -eu
repo=$(cd "$(dirname "$0")/.." && pwd)
core_src=${DISPATCH_CORE_DEBUG:-$HOME/Sites/dispatch-core/target/debug}
old_bin=$1
new_bin=$2
id="Developer ID Application: Wyat Soule (6G9AQYBJ47)"
base=/tmp/dispatch-update-e2e
w=$base-work
apps=$w/apps
export DEV_BASE=$base DISPATCH_SESSION=app-dev
export DISPATCH_CORE_HOME=$base/core
export DISPATCH_UPDATE_API=file://$w/releases.json
export DEV_APP=$apps/Dispatch.app/Contents/MacOS/dispatch-app
export DISPATCH_CORE_BIN=$apps/Dispatch.app/Contents/MacOS/dispatch-core
core() { "$DISPATCH_CORE_BIN" "$@"; }
dev() { "$repo/tools/dev.sh" "$@"; }
say() { printf '==> %s\n' "$*"; }

# Clean slate.
if [ -x "$DISPATCH_CORE_BIN" ]; then core core stop >/dev/null 2>&1 || true; fi
rm -rf "$w" "$base"
mkdir -p "$apps" "$w/dist"

# $1 version, $2 window program, $3 folder to make Dispatch.app in.
bundle() {
  app=$3/Dispatch.app
  mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"
  cp "$2" "$app/Contents/MacOS/dispatch-app"
  cp "$core_src/dispatch-core" "$app/Contents/MacOS/dispatch-core"
  sed -e "s/@VERSION@/$1/g" -e "s/@MIN_MACOS@/11.0/g" "$repo/packaging/macos/Info.plist" >"$app/Contents/Info.plist"
  printf 'APPL????' >"$app/Contents/PkgInfo"
  cp "$repo/packaging/macos/Dispatch.icns" "$app/Contents/Resources/"
  codesign --force --timestamp=none --options runtime --sign "$id" "$app/Contents/MacOS/dispatch-core"
  codesign --force --timestamp=none --options runtime --sign "$id" "$app"
  codesign --verify --deep --strict "$app"
}

say "installing 1.0.1 at $apps/Dispatch.app"
bundle 1.0.1 "$old_bin" "$apps"

say "making the 1.0.2 disk image"
stage=$w/stage
mkdir -p "$stage"
bundle 1.0.2 "$new_bin" "$stage"
ln -s /Applications "$stage/Applications"
dmg=$w/dist/Dispatch_1.0.2_universal.dmg
hdiutil create -quiet -volname Dispatch -srcfolder "$stage" -fs HFS+ -format UDZO -ov "$dmg"
rm -rf "$stage"
cat >"$w/releases.json" <<EOF
[
  {"tag_name": "app-v1.0.2", "draft": false, "prerelease": false,
   "html_url": "https://github.com/Riffle-Works/dispatch-app/releases/tag/app-v1.0.2",
   "assets": [{"name": "Dispatch_1.0.2_universal.dmg", "browser_download_url": "file://$dmg"}]},
  {"tag_name": "app-v1.0.1", "draft": false, "prerelease": false,
   "assets": [{"name": "Dispatch_1.0.1_universal.dmg", "browser_download_url": "file:///nowhere.dmg"}]}
]
EOF

say "a project with a live run parked at a gate"
proj=$w/project
mkdir -p "$proj/.dispatch"
git init -q --bare -b main "$w/origin.git"
git -C "$proj" init -q -b main
echo one >"$proj/README.md"
: >"$proj/.dispatch/config.yml"
git -C "$proj" add -A
git -C "$proj" -c user.name=t -c user.email=t@t commit -q -m first
git -C "$proj" remote add origin "$w/origin.git"
git -C "$proj" push -q origin main
core project add "$proj" --name p --json >/dev/null
task=$(core call task.create '{"project":"p","title":"Run a command","writes":["made.txt"],"body":"## Description\n\nDo it.\n"}' | python3 -c 'import json,sys; print(json.load(sys.stdin)["task"]["id"])')
cat >"$w/script.json" <<'EOF'
{"work": [
  {"say": "I need to run a command."},
  {"tool": "Bash", "input": {"command": "echo made > made.txt"}, "ask": true},
  {"commit": "Run the command"}
]}
EOF
run=$(core call run.start "{\"project\":\"p\",\"task\":\"$task\",\"agent\":\"claude\",\"program\":\"$core_src/dispatch-fake-agent\",\"env\":{\"DISPATCH_FAKE_SCRIPT\":\"$w/script.json\"}}" | python3 -c 'import json,sys; print(json.load(sys.stdin)["id"])')
gate=
for _ in $(seq 1 600); do
  sess=$(core call run.get "{\"run\":\"$run\"}" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("session") or "")' 2>/dev/null || true)
  if [ -n "$sess" ]; then
    gate=$(core call session.get "{\"session\":\"$sess\"}" | python3 -c 'import json,sys; print(json.load(sys.stdin).get("waitingOn") or "")' 2>/dev/null || true)
  fi
  [ -n "$gate" ] && break
  sleep 0.1
done
[ -n "$gate" ] || { core call run.get "{\"run\":\"$run\"}"; echo "no gate"; exit 1; }
say "run $run waits on gate $gate"
core call run.get "{\"run\":\"$run\"}" >"$w/run-before.json"
core terminal list --json >"$w/terminals-before.json"
core core status --json >"$w/core-before.json"
pgrep -fl "dispatch-fake-agent" >"$w/agents-before.txt" || true

say "opening the 1.0.1 window"
dev >"$w/window-1.log" 2>&1 &
for _ in $(seq 1 600); do
  v=$(dev status 2>/dev/null | python3 -c 'import json,sys; s=json.load(sys.stdin); print((s.get("update") or {}).get("latest") and s["update"]["latest"]["version"] or "")' 2>/dev/null || true)
  [ "$v" = 1.0.2 ] && break
  sleep 0.5
done
[ "$v" = 1.0.2 ] || { dev status; echo "the window never offered 1.0.2"; exit 1; }
say "the window offers 1.0.2"
sleep 2
dev shot "$w/offer.png" || true
old_pid=$(dev status | python3 -c 'import json,sys; print(json.load(sys.stdin)["pid"])')

say "installing the update"
dev click update-install
for _ in $(seq 1 1200); do
  cur=$(dev status 2>/dev/null | python3 -c 'import json,sys; s=json.load(sys.stdin); print(s["pid"], s["update"]["current"])' 2>/dev/null || true)
  case $cur in
    *" 1.0.2") [ "${cur% *}" != "$old_pid" ] && break ;;
  esac
  sleep 0.5
done
case $cur in *" 1.0.2") ;; *) echo "the window did not come back on 1.0.2 ($cur)"; exit 1 ;; esac
say "the window came back: pid ${cur% *}, version 1.0.2"
/usr/libexec/PlistBuddy -c "Print :CFBundleShortVersionString" "$apps/Dispatch.app/Contents/Info.plist"
ls -a "$apps"
sleep 3
dev shot "$w/after.png" || true

core core status --json >"$w/core-after.json"
core terminal list --json >"$w/terminals-after.json"
core call run.get "{\"run\":\"$run\"}" >"$w/run-after.json"
core call session.get "{\"session\":\"$sess\"}" | python3 -c 'import json,sys; s=json.load(sys.stdin); print("  session after:", s["state"], "waiting on", s["waitingOn"])'
core call gate.get "{\"gate\":\"$gate\"}" | python3 -c 'import json,sys; g=json.load(sys.stdin); print("  gate still open:", g.get("answer") is None)' 
pgrep -fl "dispatch-fake-agent" >"$w/agents-after.txt" || true
say "core before/after:"
python3 - "$w" <<'EOF'
import json, sys
w = sys.argv[1]
b = json.load(open(f"{w}/core-before.json")); a = json.load(open(f"{w}/core-after.json"))
print("  core pid", b.get("pid"), "->", a.get("pid"))
rb = json.load(open(f"{w}/run-before.json")); ra = json.load(open(f"{w}/run-after.json"))
print("  run", rb["state"], "->", ra["state"])
EOF
echo "  agents before: $(cat "$w/agents-before.txt")"
echo "  agents after:  $(cat "$w/agents-after.txt")"

say "answering the gate; the run must finish"
core call gate.answer "{\"gate\":\"$gate\",\"choice\":\"approve\"}" >/dev/null
for _ in $(seq 1 600); do
  st=$(core call run.get "{\"run\":\"$run\"}" | python3 -c 'import json,sys; print(json.load(sys.stdin)["state"])')
  [ "$st" = ready ] && break
  sleep 0.1
done
say "run state: $st"
[ "$st" = ready ]
git -C "$proj" log --all --oneline | head -3
dev run app.quit >/dev/null 2>&1 || true
core core stop >/dev/null 2>&1 || true
say "passed"
