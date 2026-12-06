#!/bin/sh
# Builds Dispatch.app (the window and the core, both universal binaries),
# the window being the Tauri app in web/ (DISPATCH_WINDOW=gpui builds the old
# GPUI one from crates/dispatch-app instead),
# signs it with the hardened runtime, wraps it in a signed DMG and, when
# notary credentials are given, notarizes and staples the DMG.
#
#   scripts/package-macos.sh        or        just package
#
# Environment:
#   DISPATCH_CORE_REPO      the dispatch-core checkout (default ../dispatch-core)
#   DISPATCH_CORE_TARGET    cargo target dir for the core (default target/core,
#                           so it never waits on the core repo's own builds)
#   APPLE_SIGNING_IDENTITY  codesign identity
#                           (default "Developer ID Application: Wyat Soule (6G9AQYBJ47)")
#   DISPATCH_WINDOW         tauri (default) or gpui
#   DISPATCH_CORE_PREBUILT  a universal dispatch-core to put in the app instead
#                           of building one (it is signed again here)
#   NOTARY_PROFILE          a `xcrun notarytool store-credentials` profile, or
#   APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID
#                           an Apple ID and app-specific password; with neither
#                           the DMG is signed but not notarized
#
# Output: dist/Dispatch_<version>_universal.dmg (and dist/Dispatch.app).
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
core_target=${DISPATCH_CORE_TARGET:-$root/target/core}
identity=${APPLE_SIGNING_IDENTITY:-Developer ID Application: Wyat Soule (6G9AQYBJ47)}
targets="aarch64-apple-darwin x86_64-apple-darwin"
host=$(rustc -vV | sed -n 's/^host: //p')
# The Tauri window renders in the system WebKit; web/ targets Safari 16 (macOS 13).
window=${DISPATCH_WINDOW:-tauri}
if [ "$window" = gpui ]; then min_macos=11.0; else min_macos=13.0; fi
dist=$root/dist

say() { printf '==> %s\n' "$*"; }
die() { printf 'package-macos: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || die "builds on macOS only"

# The app's version: the first `version` under [workspace.package].
version=$(awk '/^\[workspace\.package\]/ { s = 1; next } /^\[/ { s = 0 }
  s && /^version *=/ { gsub(/.*= *"|".*/, ""); print; exit }' "$root/Cargo.toml")
[ -n "$version" ] || die "no [workspace.package] version in Cargo.toml"
dmg=$dist/Dispatch_${version}_universal.dmg
say "Dispatch $version ($window window)"
if [ "$window" = tauri ]; then
  # web/src-tauri is its own workspace; its version must be the release's,
  # because the updater compares it (update.rs, CARGO_PKG_VERSION).
  for f in "$root/web/src-tauri/Cargo.toml" "$root/web/src-tauri/tauri.conf.json"; do
    grep -q "\"\{0,1\}version\"\{0,1\} *[:=] *\"$version\"" "$f" ||
      die "$f does not say version $version; set it to the workspace's"
  done
fi

export MACOSX_DEPLOYMENT_TARGET=$min_macos

# Builds one package of one workspace for both targets and joins them.
# $1 workspace dir, $2 package, $3 target dir, $4 output file, then any
# extra cargo arguments.
build_universal() {
  ws=$1 pkg=$2 tdir=$3 out=$4
  shift 4
  slices=
  for t in $targets; do
    say "building $pkg for $t"
    if [ "$t" = "$host" ]; then
      # The machine's own target builds where everyday release builds go, so
      # it reuses them.
      (cd "$ws" && CARGO_TARGET_DIR=$tdir cargo build --release --locked -p "$pkg" "$@")
      slices="$slices $tdir/release/$pkg"
    else
      (cd "$ws" && rustup target add "$t" >/dev/null)
      (cd "$ws" && CARGO_TARGET_DIR=$tdir cargo build --release --locked -p "$pkg" --target "$t" "$@")
      slices="$slices $tdir/$t/release/$pkg"
    fi
  done
  # shellcheck disable=SC2086 # two paths without spaces
  lipo -create -output "$out" $slices
  lipo -info "$out"
}

app=$dist/Dispatch.app
rm -rf "$app" "$dmg"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

if [ "$window" = tauri ]; then
  # The page is compiled into the binary (custom-protocol), so build it first.
  say "building the web frontend"
  (cd "$root/web" && pnpm install --frozen-lockfile && pnpm build)
  build_universal "$root/web/src-tauri" dispatch-app "$root/web/src-tauri/target" \
    "$app/Contents/MacOS/dispatch-app" --features tauri/custom-protocol
else
  build_universal "$root" dispatch-app "$root/target" "$app/Contents/MacOS/dispatch-app"
fi
if [ -n "${DISPATCH_CORE_PREBUILT:-}" ]; then
  say "using the core at $DISPATCH_CORE_PREBUILT"
  lipo -info "$DISPATCH_CORE_PREBUILT" | grep -q 'x86_64 arm64\|arm64 x86_64' ||
    die "$DISPATCH_CORE_PREBUILT is not a universal binary"
  cp "$DISPATCH_CORE_PREBUILT" "$app/Contents/MacOS/dispatch-core"
else
  core_repo=$(cd "${DISPATCH_CORE_REPO:-$root/../dispatch-core}" && pwd)
  build_universal "$core_repo" dispatch-core "$core_target" "$app/Contents/MacOS/dispatch-core"
fi

sed -e "s/@VERSION@/$version/g" -e "s/@MIN_MACOS@/$min_macos/g" \
  "$root/packaging/macos/Info.plist" >"$app/Contents/Info.plist"
plutil -lint "$app/Contents/Info.plist" >/dev/null
printf 'APPL????' >"$app/Contents/PkgInfo"
cp "$root/packaging/macos/Dispatch.icns" "$app/Contents/Resources/Dispatch.icns"

# Inside out: the core first, then the bundle (which seals the main program).
say "signing with $identity"
codesign --force --timestamp --options runtime --sign "$identity" \
  "$app/Contents/MacOS/dispatch-core"
codesign --force --timestamp --options runtime --sign "$identity" "$app"
codesign --verify --deep --strict --verbose=2 "$app"

say "making $dmg"
stage=$(mktemp -d)
trap 'rm -rf "$stage"' EXIT
ditto "$app" "$stage/Dispatch.app"
ln -s /Applications "$stage/Applications"
hdiutil create -quiet -volname Dispatch -srcfolder "$stage" -fs HFS+ \
  -format UDZO -ov "$dmg"
codesign --force --timestamp --sign "$identity" "$dmg"
codesign --verify --verbose=2 "$dmg"

# Notarizes the DMG (which covers the app inside it) and staples the ticket.
if [ -n "${NOTARY_PROFILE:-}" ]; then
  set -- --keychain-profile "$NOTARY_PROFILE"
elif [ -n "${APPLE_ID:-}" ] && [ -n "${APPLE_PASSWORD:-}" ] && [ -n "${APPLE_TEAM_ID:-}" ]; then
  set -- --apple-id "$APPLE_ID" --password "$APPLE_PASSWORD" --team-id "$APPLE_TEAM_ID"
else
  set --
fi
if [ $# -gt 0 ]; then
  say "notarizing (this waits for Apple)"
  out=$(xcrun notarytool submit "$dmg" "$@" --wait) || {
    printf '%s\n' "$out" >&2
    die "notarytool submit failed"
  }
  printf '%s\n' "$out"
  case $out in
    *"status: Accepted"*) ;;
    *) die "notarization was not accepted; see \`xcrun notarytool log <id>\`" ;;
  esac
  xcrun stapler staple "$dmg"
  xcrun stapler validate "$dmg"
  spctl -a -vv -t open --context context:primary-signature "$dmg"
else
  say "not notarized: set NOTARY_PROFILE, or APPLE_ID, APPLE_PASSWORD and APPLE_TEAM_ID"
fi

say "done: $dmg ($(du -h "$dmg" | cut -f1))"
