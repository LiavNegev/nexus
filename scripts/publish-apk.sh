#!/usr/bin/env bash
# publish-apk.sh - build the signed Android APK and put it where the Nexus server serves it from.
#
# What it does (and nothing more; it never deploys or restarts anything):
#   1. runs the unit tests and builds the release APK in mobile/
#   2. refuses to continue if the APK is not signed
#   3. copies it to $MOBILE_RELEASES_DIR/nexus-<versionCode>.apk
#   4. writes $MOBILE_RELEASES_DIR/latest.json (the server reads this file)
#   5. keeps the 3 newest APKs and deletes older ones
#
# Usage:  scripts/publish-apk.sh [-n "release notes"]
# Env:    MOBILE_RELEASES_HOST_DIR  target folder on this machine, the same value docker-compose
#         mounts into web and worker (default: $HOME/nexus-mobile-releases)
#         ANDROID_HOME         Android SDK (default: $HOME/Android/Sdk)
set -euo pipefail

notes=""
while getopts "n:" opt; do
  case "$opt" in
    n) notes="$OPTARG" ;;
    *) echo "usage: $0 [-n \"release notes\"]" >&2; exit 2 ;;
  esac
done

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out_dir="${MOBILE_RELEASES_HOST_DIR:-$HOME/nexus-mobile-releases}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"

# 1. tests + release build
cd "$repo/mobile"
./gradlew :shared:allTests :androidApp:assembleRelease

apk_dir="androidApp/build/outputs/apk/release"
apk="$(ls "$apk_dir"/*.apk 2>/dev/null | head -n1 || true)"
if [ -z "$apk" ]; then echo "ERROR: no release APK found in $apk_dir" >&2; exit 1; fi
case "$apk" in *unsigned*)
  echo "ERROR: the APK is unsigned. Create ~/.config/nexus/android-signing.properties (see docs/building-the-apk.md)." >&2
  exit 1 ;;
esac

# 2. make sure it carries a signature (apksigner ships with the SDK build-tools)
build_tools="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n1)"
if [ -x "$build_tools/apksigner" ]; then
  "$build_tools/apksigner" verify "$apk" >/dev/null || { echo "ERROR: apksigner could not verify $apk" >&2; exit 1; }
fi

# 3. version info read from the built APK itself
badging="$("$build_tools/aapt2" dump badging "$apk")"
version_code="$(printf '%s\n' "$badging" | sed -n "s/.*versionCode='\([0-9]*\)'.*/\1/p" | head -n1)"
version_name="$(printf '%s\n' "$badging" | sed -n "s/.*versionName='\([^']*\)'.*/\1/p" | head -n1)"
if [ -z "$version_code" ] || [ -z "$version_name" ]; then echo "ERROR: could not read the version from the APK" >&2; exit 1; fi

sha="$(sha256sum "$apk" | cut -d' ' -f1)"
size="$(stat -c %s "$apk")"
published="$(date -u +%Y-%m-%dT%H:%M:%SZ)"
file="nexus-${version_code}.apk"

# 4. copy, then write latest.json atomically (temp file + rename)
mkdir -p "$out_dir"
cp "$apk" "$out_dir/$file.tmp" && mv "$out_dir/$file.tmp" "$out_dir/$file"

# JSON-escape the notes (backslash, quote, newline, tab)
esc_notes="$(printf '%s' "$notes" | sed -e 's/\\/\\\\/g' -e 's/"/\\"/g' -e 's/\t/\\t/g' | awk 'BEGIN{ORS="\\n"} {print}' | sed 's/\\n$//')"
tmp="$(mktemp "$out_dir/.latest.json.XXXXXX")"
cat > "$tmp" <<JSON
{
  "versionCode": $version_code,
  "versionName": "$version_name",
  "sha256": "$sha",
  "size": $size,
  "publishedAt": "$published",
  "notes": "$esc_notes",
  "file": "$file"
}
JSON
chmod 644 "$tmp"
mv "$tmp" "$out_dir/latest.json"

# 5. keep only the 3 newest APKs
ls -1 "$out_dir"/nexus-*.apk 2>/dev/null | sort -t- -k2 -n -r | tail -n +4 | while read -r old; do
  rm -f -- "$old"
  echo "removed old release: $(basename "$old")"
done

echo "published $file  (versionName $version_name, $size bytes)"
echo "sha256   $sha"
echo "folder   $out_dir"
echo "The server picks it up from latest.json; nothing was deployed or restarted."
