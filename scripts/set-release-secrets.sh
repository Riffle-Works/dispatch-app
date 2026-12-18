#!/bin/sh
# Gives .github/workflows/release.yml the secrets it needs, from this Mac.
# Run it yourself, once (and again whenever one of them changes):
#
#   scripts/set-release-secrets.sh
#
# What it sets on wsoule/dispatch-app:
#   APPLE_CERTIFICATE, APPLE_CERTIFICATE_PASSWORD
#       the "Developer ID Application: Wyat Soule (6G9AQYBJ47)" certificate
#       and its key, from the login keychain (macOS asks you to allow the
#       export), repacked alone in a .p12 under a fresh random password
#   APPLE_ID, APPLE_PASSWORD, APPLE_TEAM_ID
#       for notarizing: your Apple ID and an app-specific password
#       (https://account.apple.com > Sign-In and Security > App-Specific Passwords)
#   DISPATCH_CORE_KEY
#       a new read-only deploy key on wsoule/dispatch-core
#   DISPATCH_RELEASE_TOKEN
#       a fine-grained token with Contents read and write on wsoule/dispatch
#       and wsoule/homebrew-tap
#
# Nothing is printed and every file it writes is deleted when it ends.
set -eu

repo=wsoule/dispatch-app
team=6G9AQYBJ47
identity="Developer ID Application: Wyat Soule ($team)"
openssl=/usr/bin/openssl # LibreSSL: its .p12 imports on the macOS runner

die() { printf 'set-release-secrets: %s\n' "$*" >&2; exit 1; }
say() { printf '==> %s\n' "$*"; }
ask() { # ask <prompt> -> the answer, not echoed
  printf '%s: ' "$1" >&2
  stty -echo; IFS= read -r answer; stty echo; printf '\n' >&2
  [ -n "$answer" ] || die "nothing entered"
  printf '%s' "$answer"
}
put() { gh secret set "$1" --repo "$repo" > /dev/null; } # value on stdin

gh auth status > /dev/null 2>&1 || die "sign in to gh first: gh auth login"
security find-identity -v -p codesigning | grep -qF "$identity" \
  || die "no \"$identity\" in your keychain"

tmp=$(mktemp -d)
trap 'rm -rf "$tmp"; stty echo 2> /dev/null || true' EXIT INT TERM
chmod 700 "$tmp"

say "Exporting the signing certificate (allow it in the dialog macOS shows)"
all_pw=$($openssl rand -hex 24)
security export -t identities -f pkcs12 -P "$all_pw" -o "$tmp/all.p12" > /dev/null
$openssl pkcs12 -in "$tmp/all.p12" -passin "pass:$all_pw" -nodes -out "$tmp/all.pem" 2> /dev/null

# Split the export into its certificates and keys, then keep the one
# certificate and the key that belongs to it: the export holds every identity.
awk -v d="$tmp" '
  /-----BEGIN CERTIFICATE-----/ { n++; f = d "/cert" n ".pem" }
  /-----BEGIN .*PRIVATE KEY-----/ { k++; f = d "/key" k ".pem" }
  f { print > f }
  /-----END / { close(f); f = "" }
' "$tmp/all.pem"
cert=
for c in "$tmp"/cert*.pem; do
  if $openssl x509 -in "$c" -noout -subject | grep -q "OU *= *$team"; then
    $openssl x509 -in "$c" -noout -subject | grep -q "Developer ID Application" && cert=$c
  fi
done
[ -n "$cert" ] || die "the export had no Developer ID certificate for $team"
want=$($openssl x509 -in "$cert" -noout -pubkey)
key=
for k in "$tmp"/key*.pem; do
  [ "$($openssl pkey -in "$k" -pubout 2> /dev/null)" = "$want" ] && key=$k
done
[ -n "$key" ] || die "the export had no key for that certificate"

p12_pw=$($openssl rand -hex 24)
$openssl pkcs12 -export -in "$cert" -inkey "$key" -passout "pass:$p12_pw" \
  -name "$identity" -out "$tmp/release.p12"
base64 < "$tmp/release.p12" | tr -d '\n' | put APPLE_CERTIFICATE
printf '%s' "$p12_pw" | put APPLE_CERTIFICATE_PASSWORD
say "Set APPLE_CERTIFICATE and APPLE_CERTIFICATE_PASSWORD"

say "Notarizing"
printf '%s' "$team" | put APPLE_TEAM_ID
apple_id=$(ask "Apple ID (email)")
apple_pw=$(ask "App-specific password for that Apple ID")
printf '%s' "$apple_id" | put APPLE_ID
printf '%s' "$apple_pw" | put APPLE_PASSWORD
say "Set APPLE_ID, APPLE_PASSWORD and APPLE_TEAM_ID"

say "Adding a read-only deploy key on wsoule/dispatch-core"
ssh-keygen -q -t ed25519 -N '' -C "dispatch-app release CI" -f "$tmp/core_key"
gh repo deploy-key add "$tmp/core_key.pub" --repo wsoule/dispatch-core \
  --title "dispatch-app release CI $(date +%Y-%m-%d)" > /dev/null
put DISPATCH_CORE_KEY < "$tmp/core_key"
say "Set DISPATCH_CORE_KEY"

say "Release token"
printf '%s\n' "Create one at https://github.com/settings/personal-access-tokens/new" \
  "  Repository access: Only select repositories > wsoule/dispatch and wsoule/homebrew-tap" \
  "  Permissions: Contents > Read and write" >&2
token=$(ask "Paste the token")
printf '%s' "$token" | put DISPATCH_RELEASE_TOKEN
say "Set DISPATCH_RELEASE_TOKEN"

say "Done. Secrets on $repo:"
gh secret list --repo "$repo"
