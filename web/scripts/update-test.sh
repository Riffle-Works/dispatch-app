#!/bin/sh
# Proves a shipped GPUI Dispatch (1.0.x) updates itself into the Tauri window,
# on this machine, with nothing from the network: a copy of the installed app
# in a scratch folder, its own scratch core, and a local release list offering
# a DMG that scripts/package-macos.sh made.
#
#   web/scripts/update-test.sh <the new DMG> <its version>
#
# e.g. after packaging a test build as 1.0.99:
#   web/scripts/update-test.sh dist/Dispatch_1.0.99_universal.dmg 1.0.99
#
# FROM (default ~/Applications/Dispatch.app) is the app that updates; it is
# copied, never touched. Leaves everything under /private/tmp/dwx/upd.
set -eu
dmg=$(cd "$(dirname "$1")" && pwd)/$(basename "$1")
version=$2
from=${FROM:-$HOME/Applications/Dispatch.app}
base=/private/tmp/dwx/upd
say() { printf '==> %s\n' "$*"; }

rm -rf "$base"
mkdir -p "$base/app" "$base/core"
ditto "$from" "$base/Dispatch.app"
old=$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$base/Dispatch.app/Contents/Info.plist")
say "updating a copy of Dispatch $old to $version"
cat >"$base/releases.json" <<EOF
[{"tag_name": "app-v$version", "draft": false, "prerelease": false, "html_url": "file://$base",
  "assets": [{"name": "Dispatch_${version}_universal.dmg", "browser_download_url": "file://$dmg"}]}]
EOF

export DISPATCH_UPDATE_API="file://$base/releases.json"
export DISPATCH_APP_HOME=$base/app DISPATCH_CORE_HOME=$base/core DISPATCH_SESSION=upd
unset DISPATCH_CORE_BIN
app=$base/Dispatch.app/Contents/MacOS/dispatch-app
"$app" >"$base/old.log" 2>&1 &
i=0
until "$app" status >/dev/null 2>&1; do
  i=$((i + 1)); [ $i -lt 120 ] || { echo "the old window never answered" >&2; exit 1; }
  sleep 1
done
say "Dispatch $old is up; asking it to look for an update"
"$app" run update.check >/dev/null
i=0
until "$app" status 2>/dev/null | grep -q "\"version\": \"$version\""; do
  i=$((i + 1)); [ $i -lt 60 ] || { "$app" status | grep -A8 '"update"'; echo "it never found $version" >&2; exit 1; }
  sleep 1
done
say "it found $version; installing"
"$app" run update.install >/dev/null
i=0
until [ "$(/usr/libexec/PlistBuddy -c 'Print :CFBundleShortVersionString' "$base/Dispatch.app/Contents/Info.plist" 2>/dev/null)" = "$version" ]; do
  i=$((i + 1)); [ $i -lt 300 ] || { tail "$base/old.log"; echo "the bundle was never replaced" >&2; exit 1; }
  sleep 1
done
say "the bundle is now $version"
i=0
until pgrep -f "$base/Dispatch.app/Contents/MacOS/dispatch-app" >/dev/null; do
  i=$((i + 1)); [ $i -lt 60 ] || { echo "the new app never started" >&2; exit 1; }
  sleep 1
done
pid=$(pgrep -f "$base/Dispatch.app/Contents/MacOS/dispatch-app" | head -1)
say "the new app runs (pid $pid): $(otool -L "$base/Dispatch.app/Contents/MacOS/dispatch-app" | grep -c WebKit.framework) WebKit link(s), so it is the Tauri window"
codesign --verify --deep --strict -R "=identifier \"foo.dispatch.Dispatch\" and anchor apple generic and certificate leaf[subject.OU] = \"6G9AQYBJ47\"" "$base/Dispatch.app" && say "signature: foo.dispatch.Dispatch, team 6G9AQYBJ47"
lipo -info "$base/Dispatch.app/Contents/MacOS/dispatch-app" "$base/Dispatch.app/Contents/MacOS/dispatch-core"
echo "$pid" >"$base/new.pid"
