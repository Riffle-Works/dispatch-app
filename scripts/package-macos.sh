#!/bin/sh
# Builds Dispatch.app (the window and the core, both universal binaries),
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
#   NOTARY_PROFILE          a `xcrun notarytool store-credentials` profile, or
#   APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID
#                           an Apple ID and app-specific password; with neither
#                           the DMG is signed but not notarized
#
# Output: dist/Dispatch_<version>_universal.dmg (and dist/Dispatch.app).
set -eu

root=$(cd "$(dirname "$0")/.." && pwd)
core_repo=$(cd "${DISPATCH_CORE_REPO:-$root/../dispatch-core}" && pwd)
core_target=${DISPATCH_CORE_TARGET:-$root/target/core}
identity=${APPLE_SIGNING_IDENTITY:-Developer ID Application: Wyat Soule (6G9AQYBJ47)}
targets="aarch64-apple-darwin x86_64-apple-darwin"
min_macos=11.0
dist=$root/dist

say() { printf '==> %s\n' "$*"; }
die() { printf 'package-macos: %s\n' "$*" >&2; exit 1; }

[ "$(uname -s)" = Darwin ] || die "builds on macOS only"

# The app's version: the first `version` under [workspace.package].
version=$(awk '/^\[workspace\.package\]/ { s = 1; next } /^\[/ { s = 0 }
  s && /^version *=/ { gsub(/.*= *"|".*/, ""); print; exit }' "$root/Cargo.toml")
[ -n "$version" ] || die "no [workspace.package] version in Cargo.toml"
dmg=$dist/Dispatch_${version}_universal.dmg
say "Dispatch $version"

export MACOSX_DEPLOYMENT_TARGET=$min_macos

# Builds one package of one workspace for both targets and joins them.
# $1 workspace dir, $2 package, $3 target dir, $4 output file.
build_universal() {
  for t in $targets; do
    say "building $2 for $t"
    (cd "$1" && rustup target add "$t" >/dev/null)
    (cd "$1" && CARGO_TARGET_DIR=$3 cargo build --release --locked -p "$2" --target "$t")
  done
  lipo -create -output "$4" \
    "$3/aarch64-apple-darwin/release/$2" "$3/x86_64-apple-darwin/release/$2"
  lipo -info "$4"
}

app=$dist/Dispatch.app
rm -rf "$app" "$dmg"
mkdir -p "$app/Contents/MacOS" "$app/Contents/Resources"

build_universal "$root" dispatch-app "$root/target" "$app/Contents/MacOS/dispatch-app"
build_universal "$core_repo" dispatch-core "$core_target" "$app/Contents/MacOS/dispatch-core"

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
