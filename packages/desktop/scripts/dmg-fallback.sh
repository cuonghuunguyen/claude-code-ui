#!/usr/bin/env bash
# DMG without Tauri's DMG step (docs/desktop-release.md): Tauri drives the Finder with AppleScript, which fails without a GUI session.
# Builds the DMG of an existing app bundle with hdiutil: the app and a link to /Applications. Same file name and folder as Tauri's DMG.
#   bash dmg-fallback.sh <target triple> <version>
# Signs the DMG with $APPLE_SIGNING_IDENTITY ("-": ad-hoc) and, with a real identity and the API key variables of the workflow, notarizes and staples it.
set -euo pipefail
triple="${1:?target triple}"
version="${2:?version}"
case "$triple" in
  aarch64-*) arch=aarch64 ;;
  x86_64-*) arch=x64 ;;
  *) echo "dmg-fallback: no macOS target $triple" >&2; exit 1 ;;
esac
here="$(cd "$(dirname "$0")" && pwd)"
bundle="$here/../src-tauri/target/$triple/release/bundle"
app="$bundle/macos/Claude UI.app"
out="$bundle/dmg/Claude UI_${version}_${arch}.dmg"
[ -d "$app" ] || { echo "dmg-fallback: $app does not exist" >&2; exit 1; }
identity="${APPLE_SIGNING_IDENTITY:--}"
stage="$(mktemp -d)"
trap 'rm -rf "$stage"' EXIT
# ditto keeps the signature, extended attributes and symlinks of the bundle.
ditto "$app" "$stage/Claude UI.app"
ln -s /Applications "$stage/Applications"
mkdir -p "$bundle/dmg"
rm -f "$out"
hdiutil create -volname "Claude UI" -srcfolder "$stage" -ov -format UDZO "$out"
if [ "$identity" = "-" ]; then
  codesign --force --sign - "$out"
else
  codesign --force --sign "$identity" --timestamp "$out"
  if [ -n "${APPLE_API_KEY:-}" ] && [ -n "${APPLE_API_KEY_PATH:-}" ] && [ -n "${APPLE_API_ISSUER:-}" ]; then
    xcrun notarytool submit "$out" --key "$APPLE_API_KEY_PATH" --key-id "$APPLE_API_KEY" --issuer "$APPLE_API_ISSUER" --wait
    xcrun stapler staple "$out"
  fi
fi
echo "dmg-fallback: $out"
