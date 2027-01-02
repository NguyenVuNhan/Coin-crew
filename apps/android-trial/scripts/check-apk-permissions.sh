#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 4 ]]; then
  echo "Usage: $0 <release_v1_apk> <release_v2_apk> <debug_v1_apk> <debug_v2_apk>" >&2
  exit 2
fi

RELEASE_V1="$1"
RELEASE_V2="$2"
DEBUG_V1="$3"
DEBUG_V2="$4"

ANDROID_SDK="${ANDROID_HOME:-${ANDROID_SDK_ROOT:-}}"
if [[ -z "$ANDROID_SDK" ]]; then
  echo "::error::ANDROID_HOME / ANDROID_SDK_ROOT not set" >&2
  exit 1
fi

BUILD_TOOLS_DIR="$(ls -1d "$ANDROID_SDK"/build-tools/* | sort -V | tail -n 1)"
AAPT2="$BUILD_TOOLS_DIR/aapt2"
APKSIGNER="$BUILD_TOOLS_DIR/apksigner"

check_apk() {
  local apk="$1"
  local expected_vc="$2"
  local is_release="$3"

  echo "=== Checking $apk (expected versionCode=$expected_vc, release=$is_release) ==="
  if [[ ! -f "$apk" ]]; then
    echo "::error::APK not found: $apk" >&2
    exit 1
  fi

  local perms
  perms="$("$AAPT2" dump permissions "$apk")"
  echo "$perms"

  # Fail on any uses-permission or permission (trial app needs zero permissions, no INTERNET).
  while IFS= read -r line; do
    if [[ "$line" == uses-permission* || "$line" == permission:* ]]; then
      echo "::error::Disallowed permission in $apk: $line" >&2
      exit 1
    fi
  done <<< "$perms"

  local manifest
  manifest="$("$AAPT2" dump xmltree --file AndroidManifest.xml "$apk")"

  if grep -E 'android\.permission\.(INTERNET|READ_SMS|RECEIVE_SMS|SEND_SMS|QUERY_ALL_PACKAGES|RECEIVE_BOOT_COMPLETED)' <<< "$manifest"; then
    echo "::error::Forbidden permission reference found in manifest of $apk" >&2
    exit 1
  fi

  if ! grep -Eq 'android:allowBackup\([^)]*\)=(\(type 0x12\)0x0|0x0|false)\b' <<< "$manifest"; then
    echo "::error::android:allowBackup=false missing in $apk" >&2
    exit 1
  fi
  if ! grep -q 'android:dataExtractionRules' <<< "$manifest"; then
    echo "::error::android:dataExtractionRules missing in $apk" >&2
    exit 1
  fi
  if ! grep -q 'android:fullBackupContent' <<< "$manifest"; then
    echo "::error::android:fullBackupContent missing in $apk" >&2
    exit 1
  fi

  local badging
  badging="$("$AAPT2" dump badging "$apk")"
  if ! grep -q "package: name='com.nvnlab.coincrew.trial' versionCode='$expected_vc'" <<< "$badging"; then
    echo "::error::Unexpected package or versionCode in $apk" >&2
    echo "$badging" | head -n 5 >&2
    exit 1
  fi

  if [[ "$is_release" == "true" ]]; then
    if grep -Eq 'android:debuggable\([^)]*\)=(\(type 0x12\)0xffffffff|0xffffffff|true)\b' <<< "$manifest"; then
      echo "::error::Release APK must not be debuggable: $apk" >&2
      exit 1
    fi
  fi

  "$APKSIGNER" verify --print-certs "$apk" >/dev/null
}

check_apk "$RELEASE_V1" "1" "true"
check_apk "$RELEASE_V2" "2" "true"
check_apk "$DEBUG_V1" "1" "false"
check_apk "$DEBUG_V2" "2" "false"

CERT_V1="$("$APKSIGNER" verify --print-certs "$RELEASE_V1" | grep 'certificate SHA-256 digest:' | head -n 1)"
CERT_V2="$("$APKSIGNER" verify --print-certs "$RELEASE_V2" | grep 'certificate SHA-256 digest:' | head -n 1)"
if [[ -z "$CERT_V1" || "$CERT_V1" != "$CERT_V2" ]]; then
  echo "::error::Release v1 and v2 APKs do not share the same signing certificate!" >&2
  exit 1
fi
echo "Confirmed identical throwaway signing certificate for release v1 and v2."

if grep -ri "play protect" apps/android-trial/app/src/main/res/ >/dev/null 2>&1; then
  echo "::error::Play Protect must never be mentioned in app resources" >&2
  exit 1
fi

echo "All APK permission, manifest, backup, and signing checks passed."
