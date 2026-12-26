#!/bin/bash
# The Mac app's signature in a release (GitHub's Mac only).
#   mac-signing.sh load              before the build: puts the signature into a keychain of its own
#   mac-signing.sh finish <bundle>   after the build: checks it, and has Apple check the disk image too
#
# With Apple's certificate ("Developer ID Application") in the secrets the app is signed with it, and Apple checks the
# app and the disk image (notarytool, stapled): a Mac then opens it without a warning. Without it the app carries our
# own stable signature, as before. Half a set of secrets, or a "no" from Apple, stops the release.
set -euo pipefail

own_name='Pulse Code Signing'  # the name inside our own certificate; it cannot change without changing the signature
fail() { echo "::error::$1" >&2; exit 1; }
one() { [ "$#" -eq 1 ] && [ -e "$1" ] || fail "Expected exactly one file, found: $*"; printf '%s' "$1"; }

import() { # name, content in base64, password
  local file="$RUNNER_TEMP/$1.p12"
  (umask 077; printf '%s' "$2" | base64 --decode > "$file")
  security import "$file" -k "$kc" -P "$3" -T /usr/bin/codesign > /dev/null
  rm -f "$file"
}

load() {
  local kcpw identities identity key missing=''
  kc="$RUNNER_TEMP/vitals-signing.keychain-db"; kcpw=$(openssl rand -hex 16)
  if [ -n "${DEVELOPER_ID_P12:-}" ]; then
    for name in DEVELOPER_ID_P12_PASSWORD NOTARY_KEY NOTARY_KEY_ID NOTARY_ISSUER_ID; do [ -n "${!name:-}" ] || missing="$missing $name"; done
    [ -z "$missing" ] || fail "Apple's certificate is there, but not:$missing. Nothing was built."
  elif [ -z "${OWN_P12:-}" ] || [ -z "${OWN_P12_PASSWORD:-}" ]; then fail 'The stable Mac signature is required'; fi

  security create-keychain -p "$kcpw" "$kc"
  security set-keychain-settings -t 5400 -u "$kc"
  security unlock-keychain -p "$kcpw" "$kc"
  security list-keychains -d user -s "$kc" $(security list-keychains -d user | tr -d '"')

  if [ -n "${DEVELOPER_ID_P12:-}" ]; then
    import developer-id "$DEVELOPER_ID_P12" "$DEVELOPER_ID_P12_PASSWORD"
    # Apple's own middle certificate; most Macs of GitHub have it already.
    if curl -fsSL --retry 3 --max-time 60 -o "$RUNNER_TEMP/apple-g2.cer" https://www.apple.com/certificateauthority/DeveloperIDG2CA.cer; then
      security import "$RUNNER_TEMP/apple-g2.cer" -k "$kc" > /dev/null 2>&1 || true
    fi
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$kcpw" "$kc" > /dev/null
    identities=$(security find-identity -v -p codesigning "$kc")
    # By its fingerprint, not its name: the name of the account's holder does not belong in a public log.
    identity=$(printf '%s\n' "$identities" | awk '/"Developer ID Application: / { print $2 }' | sort -u)
    [[ "$identity" =~ ^[0-9A-F]{40}$ ]] || fail 'The certificate in the secrets is not exactly one valid "Developer ID Application"'
    key="$RUNNER_TEMP/notary-key.p8"
    (umask 077; printf '%s' "$NOTARY_KEY" | base64 --decode > "$key")
    # Asked before the long build, not after it.
    xcrun notarytool history --key "$key" --key-id "$NOTARY_KEY_ID" --issuer "$NOTARY_ISSUER_ID" > /dev/null || fail "Apple does not accept the key for its check (notarytool). Nothing was built."
    { echo "APPLE_SIGNING_IDENTITY=$identity"; echo "APPLE_API_KEY=$NOTARY_KEY_ID"; echo "APPLE_API_ISSUER=$NOTARY_ISSUER_ID"; echo "APPLE_API_KEY_PATH=$key"; echo 'MAC_SIGNATURE=developer-id'; } >> "$GITHUB_ENV"
    echo "Signature: Apple's Developer ID, checked by Apple"
  else
    import own "$OWN_P12" "$OWN_P12_PASSWORD"
    security set-key-partition-list -S apple-tool:,apple:,codesign: -s -k "$kcpw" "$kc" > /dev/null
    security find-certificate -c "$own_name" -p "$kc" > "$RUNNER_TEMP/own.pem"
    sudo security add-trusted-cert -d -r trustRoot -p codeSign -k /Library/Keychains/System.keychain "$RUNNER_TEMP/own.pem"
    identities=$(security find-identity -v -p codesigning "$kc")
    [[ "$identities" == *"\"$own_name\""* ]] || fail 'The stable Mac signature is not valid here'
    { echo "APPLE_SIGNING_IDENTITY=$own_name"; echo 'MAC_SIGNATURE=own'; } >> "$GITHUB_ENV"
    echo 'Signature: our own stable one, not checked by Apple'
  fi
}

finish() {
  local app dmg said
  app=$(one "$1"/macos/*.app); dmg=$(one "$1"/dmg/*.dmg)
  codesign --verify --deep --strict "$app" || fail 'The app is not signed as a whole'
  if [ "${MAC_SIGNATURE:-}" = developer-id ]; then
    # The build has already had the app itself checked and stapled; the disk image is what people download.
    xcrun notarytool submit "$dmg" --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER" --wait --timeout 30m || fail 'Apple did not accept the disk image'
    xcrun stapler staple "$dmg" || fail 'Apple did not accept the disk image'
    xcrun stapler validate "$app" || fail 'The app does not carry the paper from Apple'
    said=$(spctl --assess --type execute --verbose=2 "$app" 2>&1) || fail 'A Mac would refuse the app'
    [[ "$said" == *'Notarized Developer ID'* ]] || fail 'A Mac would warn about the app'
    said=$(spctl --assess --type open --context context:primary-signature --verbose=2 "$dmg" 2>&1) || fail 'A Mac would refuse the disk image'
    [[ "$said" == *'Notarized Developer ID'* ]] || fail 'A Mac would warn about the disk image'
    rm -f "$APPLE_API_KEY_PATH"
  fi
  printf '%s\n' "${MAC_SIGNATURE:?}" > "$1/dmg/mac-signature.txt"
  echo "Mac signature: $MAC_SIGNATURE"
}

case "${1:-}" in load) load ;; finish) finish "${2:?the bundle folder}" ;; *) fail 'load or finish' ;; esac
