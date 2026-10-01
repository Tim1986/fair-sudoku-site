#!/usr/bin/env bash
# One-command TestFlight release: rebuild web bundle, sync, archive with a fresh
# build number, cloud-sign, upload. No local keychain involvement: the locked
# scene-skipper-signing keychain is temporarily hidden (and always restored) so
# cloud-managed distribution signing is used via the App Store Connect API key.
set -euo pipefail
ROOT="$(cd "$(dirname "$0")/.." && pwd)"
KEY_ID="2C5DSVY5L8"
ISSUER_ID="e2727ef6-8e1f-4e1d-824a-52dd8419075a"
KEY_PATH="$HOME/.appstoreconnect/private/keys/AuthKey_${KEY_ID}.p8"
BUILD="${1:-$(date +%Y%m%d%H%M)}"   # unique, monotonic build number

[ -f "$KEY_PATH" ] || { echo "Missing API key: $KEY_PATH"; exit 1; }

restore_keychains() {
  security list-keychains -d user -s \
    "$HOME/Library/Keychains/scene-skipper-signing.keychain-db" \
    "$HOME/Library/Keychains/login.keychain-db"
}
trap restore_keychains EXIT

bash "$ROOT/tools/build-www.sh"
(cd "$ROOT" && npx cap sync ios)

security list-keychains -d user -s login.keychain-db

cd "$ROOT/ios/App"
xcodebuild archive -project App.xcodeproj -scheme App \
  -destination 'generic/platform=iOS' -archivePath build/FairSudoku.xcarchive \
  -allowProvisioningUpdates DEVELOPMENT_TEAM=KJ44CH3KB4 CURRENT_PROJECT_VERSION="$BUILD" | tail -1
xcodebuild -exportArchive -archivePath build/FairSudoku.xcarchive \
  -exportOptionsPlist ExportOptions.plist -allowProvisioningUpdates \
  -authenticationKeyPath "$KEY_PATH" -authenticationKeyID "$KEY_ID" \
  -authenticationKeyIssuerID "$ISSUER_ID" 2>&1 | grep -iE "EXPORT (SUCCEEDED|FAILED)|Upload succeeded|error" | head -5
echo "Build $BUILD uploaded. It appears in App Store Connect → TestFlight after processing (~5–15 min)."
