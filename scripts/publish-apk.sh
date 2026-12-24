#!/usr/bin/env bash
# publish-apk.sh - build the signed Android APK and put it where the Nexus server serves it from.
#
# What it does (and nothing more; it never deploys or restarts anything):
#   1. runs the unit tests and builds the release APK in mobile/
#   2. checks the APK (see check_apk) and stops if anything is wrong: not signed, signed with another key,
#      debuggable, another package name, or an older targetSdk than the previous release
#   3. copies it to $MOBILE_RELEASES_DIR/nexus-<versionCode>.apk
#   4. writes $MOBILE_RELEASES_DIR/latest.json (the server reads this file)
#   5. keeps the 3 newest APKs and deletes older ones
#
# Usage:  scripts/publish-apk.sh [-n "release notes"]
#         scripts/publish-apk.sh --check <file.apk>    only run the checks; builds and publishes nothing
# Env:    MOBILE_RELEASES_HOST_DIR  target folder on this machine, the same value docker-compose
#         mounts into web and worker (default: $HOME/nexus-mobile-releases)
#         ANDROID_HOME         Android SDK (default: $HOME/Android/Sdk)
# shellcheck disable=SC2012 # ls is fine here: every file name is one this script or Gradle chose
set -euo pipefail

# What every published APK must be. Both values are public: anyone can read them from the APK.
# Never change them: phones refuse an update with another key or name (docs/play-protect.md).
readonly EXPECTED_PACKAGE="io.github.liavnegev.nexus"
readonly EXPECTED_CERT_SHA256="4195ec578cf339ede0f6b8b20dbd41bc1831ffe8240209ef920f9943853aba02"

usage() { echo "usage: $0 [-n \"release notes\"] | --check <file.apk>" >&2; exit 2; }
fail() { echo "ERROR: $*" >&2; exit 1; }

notes=""
check_only=""
if [ "${1:-}" = "--check" ]; then
  [ $# -eq 2 ] || usage
  check_only="$(realpath -- "$2")"
else
  while getopts "n:" opt; do
    case "$opt" in
      n) notes="$OPTARG" ;;
      *) usage ;;
    esac
  done
fi

repo="$(cd "$(dirname "${BASH_SOURCE[0]}")/.." && pwd)"
out_dir="${MOBILE_RELEASES_HOST_DIR:-$HOME/nexus-mobile-releases}"
export ANDROID_HOME="${ANDROID_HOME:-$HOME/Android/Sdk}"
build_tools="$(ls -d "$ANDROID_HOME"/build-tools/* | sort -V | tail -n1)"

target_sdk() { "$build_tools/aapt2" dump badging "$1" | sed -n "s/^targetSdkVersion:'\([0-9]*\)'.*/\1/p"; }

# Stops the script unless the APK is safe to hand to phones that already run Nexus.
check_apk() {
  local apk="$1" certs signers badging package target previous previous_target
  [ -f "$apk" ] || fail "no such file: $apk"
  for tool in apksigner aapt2; do
    [ -x "$build_tools/$tool" ] || fail "$tool not found in $build_tools; the APK cannot be checked"
  done

  certs="$("$build_tools/apksigner" verify --verbose --print-certs "$apk" 2>&1)" ||
    fail "apksigner could not verify $apk (unsigned or damaged)"
  # Every signer line must be the pinned one, so an extra signer is refused too.
  signers="$(printf '%s\n' "$certs" | sed -n 's/^.*certificate SHA-256 digest: //p' | sort -u)"
  [ "$signers" = "$EXPECTED_CERT_SHA256" ] ||
    fail "the APK is signed with another key. Expected $EXPECTED_CERT_SHA256, found: ${signers:-none}"
  for scheme in v2 v3; do
    grep -q "^Verified using $scheme scheme .*: true$" <<<"$certs" || fail "the APK has no $scheme signature"
  done

  badging="$("$build_tools/aapt2" dump badging "$apk")" || fail "aapt2 could not read $apk"
  package="$(printf '%s\n' "$badging" | sed -n "s/^package: name='\([^']*\)'.*/\1/p")"
  [ "$package" = "$EXPECTED_PACKAGE" ] || fail "the package name is '$package', expected $EXPECTED_PACKAGE"
  if grep -q '^application-debuggable' <<<"$badging"; then fail "the APK is debuggable; publish a release build"; fi

  target="$(target_sdk "$apk")"
  [ -n "$target" ] || fail "could not read targetSdk from the APK"
  # The previous release is the one latest.json names; there is none before the first publish.
  if [ -f "$out_dir/latest.json" ]; then
    previous="$(sed -n 's/^ *"file": *"\([^"/]*\)".*/\1/p' "$out_dir/latest.json")"
    if [ -n "$previous" ] && [ -f "$out_dir/$previous" ]; then
      previous_target="$(target_sdk "$out_dir/$previous")"
      [ "$target" -ge "${previous_target:-0}" ] ||
        fail "targetSdk went down: $target, but $previous has $previous_target"
    else
      echo "WARNING: the previous APK is missing from $out_dir; targetSdk was not compared" >&2
    fi
  fi
  echo "checks passed: $package, release build, pinned key, v2+v3 signature, targetSdk $target"
}

if [ -n "$check_only" ]; then check_apk "$check_only"; exit 0; fi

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

# 2. signature, key, package name, debuggable, targetSdk
check_apk "$apk"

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
