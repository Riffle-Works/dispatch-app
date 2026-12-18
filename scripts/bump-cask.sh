#!/bin/sh
# Points the Homebrew cask in wsoule/homebrew-tap at a published release:
#
#   scripts/bump-cask.sh <version> <dmg>
#
# The DMG must be the exact file attached to the app-v<version> release, since
# its SHA-256 goes into the cask. Commits through the GitHub API with whatever
# token gh uses (GH_TOKEN in CI): it needs Contents read and write on
# wsoule/homebrew-tap. DRY_RUN=1 prints the new cask instead of committing.
set -eu

version=${1:?usage: bump-cask.sh <version> <dmg>}
dmg=${2:?usage: bump-cask.sh <version> <dmg>}
tap=wsoule/homebrew-tap
path=Casks/dispatch.rb

sha=$(shasum -a 256 "$dmg" | cut -d' ' -f1)
current=$(gh api "repos/$tap/contents/$path")
blob=$(printf '%s' "$current" | jq -r .sha)
old=$(printf '%s' "$current" | jq -r .content | base64 --decode)

new=$(printf '%s\n' "$old" | sed \
  -e "s/^  version \"[^\"]*\"/  version \"$version\"/" \
  -e "s/^  sha256 \"[0-9a-f]*\"/  sha256 \"$sha\"/")

if [ "$new" = "$old" ]; then
  echo "The cask is already at $version"
  exit 0
fi
case $new in
*"version \"$version\""*"sha256 \"$sha\""*) ;;
*) echo "Could not find the version and sha256 lines in $path" >&2; exit 1 ;;
esac

if [ "${DRY_RUN:-}" = 1 ]; then
  printf '%s\n' "$new"
  exit 0
fi

printf '%s\n' "$new" | base64 | tr -d '\n' > "${TMPDIR:-/tmp}/cask.b64"
gh api -X PUT "repos/$tap/contents/$path" \
  -f message="dispatch $version (notarized)" \
  -f sha="$blob" \
  -F content=@"${TMPDIR:-/tmp}/cask.b64" > /dev/null
rm -f "${TMPDIR:-/tmp}/cask.b64"
echo "Homebrew cask now installs Dispatch $version"
