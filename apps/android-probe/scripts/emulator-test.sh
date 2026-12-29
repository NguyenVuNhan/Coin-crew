#!/usr/bin/env bash
set -euo pipefail

if [[ $# -ne 6 ]]; then
  echo "Usage: $0 <api_level> <debug_v1_apk> <debug_v2_apk> <release_v1_apk> <release_v2_apk> <screenshot_dir>" >&2
  exit 2
fi

API_LEVEL="$1"
DEBUG_V1="$2"
DEBUG_V2="$3"
RELEASE_V1="$4"
RELEASE_V2="$5"
SCREENSHOT_DIR="$6"

PKG="com.nvnlab.coincrew.probe"
LISTENER="${PKG}/${PKG}.ProbeNotificationListenerService"
mkdir -p "$SCREENSHOT_DIR"

read_report() {
  adb shell run-as "$PKG" cat files/debug_report.txt 2>/dev/null || true
}

wait_for_report_pattern() {
  local pattern="$1"
  local timeout_sec="${2:-30}"
  local elapsed=0
  while (( elapsed < timeout_sec )); do
    local report
    report="$(read_report)"
    if grep -Eq "$pattern" <<< "$report"; then
      return 0
    fi
    sleep 1
    elapsed=$((elapsed + 1))
  done
  echo "::error::Timed out waiting for pattern '$pattern' in report (API $API_LEVEL)" >&2
  echo "--- Last debug_report.txt ---" >&2
  read_report >&2
  return 1
}

echo "=== Emulator test starting (API $API_LEVEL) ==="
adb wait-for-device
adb shell wm dismiss-keyguard || true
adb logcat -c || true

# 1. Install debug v1 (accepts com.android.shell for emulator tests only)
adb uninstall "$PKG" >/dev/null 2>&1 || true
adb install -r "$DEBUG_V1"

# 2. Allow listener and open the app
adb shell cmd notification allow_listener "$LISTENER"
adb shell am start -W -n "${PKG}/.MainActivity"

wait_for_report_pattern "LISTENER_CONNECTED" 30
wait_for_report_pattern "APP_OPENED" 15
wait_for_report_pattern "ACCESS_GRANTED" 15

# 3. Post synthetic test notifications via cmd notification post (sent as com.android.shell)
# 3a. Payment notification with amount
adb shell 'cmd notification post -t "VCB SECRET_TITLE_1" SECRET_TAG_PAY "So du TK 1234 -500,000 VND cho SECRET_PAYEE_ALPHA"'
sleep 1

# 3b. Repeat same key & same text within 2 minutes
adb shell 'cmd notification post -t "VCB SECRET_TITLE_1" SECRET_TAG_PAY "So du TK 1234 -500,000 VND cho SECRET_PAYEE_ALPHA"'
sleep 1

# 3c. OTP notification with BigTextStyle
adb shell 'cmd notification post -S bigtext --bigtext "Ma OTP cua ban la 482913. Khong cung cap cho bat ky ai." -t "OTP SECRET_TITLE_2" SECRET_TAG_OTP "Thong bao bao mat"'
sleep 1

# 3d. First hidden sensitive notification
adb shell 'cmd notification post -t "Hidden App" SECRET_TAG_HID1 "Sensitive notification content hidden"'
sleep 1

# 3e. Second hidden sensitive notification with same title and placeholder text
adb shell 'cmd notification post -t "Hidden App" SECRET_TAG_HID2 "Sensitive notification content hidden"'
sleep 1

# Wait for all 5 notifications to be recorded
wait_for_report_pattern "com\.android\.shell \(.*\): [5-9]" 25

REPORT="$(read_report)"
echo "--- Report snapshot (API $API_LEVEL, v1) ---"
echo "$REPORT"

# 4. Assert expected facts are present in report
assert_report_has() {
  local pattern="$1"
  local desc="$2"
  if ! grep -Eq "$pattern" <<< "$REPORT"; then
    echo "::error::Missing expected fact ($desc) on API $API_LEVEL: /$pattern/" >&2
    exit 1
  fi
}

assert_report_has "NotificationAccess: ON" "access ON"
assert_report_has "ListenerConnected: YES" "listener connected"
assert_report_has "App: 1\.0\.0-debug \(code 1," "app version 1"
assert_report_has "NOTIFICATION pkg=com\.android\.shell .* title=1\(18\) text=1\(49\) .* sameKey=0 sameText2m=0 hidden=0\(len=0,sameTitle=0,sameText=0\) otp=0 amount=1" "payment notification facts"
assert_report_has "NOTIFICATION pkg=com\.android\.shell .* title=1\(18\) text=1\(49\) .* sameKey=1 sameText2m=1 .* otp=0 amount=1" "repeat key and 2m text facts"
assert_report_has "NOTIFICATION pkg=com\.android\.shell .* bigText=1\(55\) .* template=android\.app\.Notification\\\$BigTextStyle .* otp=1 amount=0" "OTP BigText facts"
assert_report_has "NOTIFICATION pkg=com\.android\.shell .* hidden=1\(len=37,sameTitle=0,sameText=0\)" "first hidden notification facts"
assert_report_has "NOTIFICATION pkg=com\.android\.shell .* sameText2m=1 hidden=1\(len=37,sameTitle=1,sameText=1\)" "second hidden notification matching previous"

# 5. Hard rule verification: ZERO cleartext secrets in report, SQLite DB, SharedPreferences, or app logcat
TMP_AUDIT="$(mktemp -d)"
trap 'rm -rf "$TMP_AUDIT"' EXIT

adb exec-out run-as "$PKG" cat files/debug_report.txt > "$TMP_AUDIT/debug_report.txt"
adb exec-out run-as "$PKG" cat databases/probe.db > "$TMP_AUDIT/probe.db"
adb exec-out run-as "$PKG" cat shared_prefs/probe_meta.xml > "$TMP_AUDIT/probe_meta.xml" 2>/dev/null || true
APP_PID="$(adb shell pidof "$PKG" | tr -d '\r' | awk '{print $1}')"
if [[ -n "$APP_PID" ]]; then
  adb logcat -d --pid="$APP_PID" > "$TMP_AUDIT/app_logcat.txt" || true
fi

FORBIDDEN_SECRETS=(
  "SECRET_TITLE_1"
  "SECRET_PAYEE_ALPHA"
  "SECRET_TAG_PAY"
  "SECRET_TITLE_2"
  "SECRET_TAG_OTP"
  "Thong bao bao mat"
  "482913"
  "500,000"
  "Sensitive notification content hidden"
  "SECRET_TAG_HID1"
  "SECRET_TAG_HID2"
)

for secret in "${FORBIDDEN_SECRETS[@]}"; do
  if grep -a -F "$secret" "$TMP_AUDIT"/* >/dev/null 2>&1; then
    echo "::error::PRIVACY VIOLATION on API $API_LEVEL: secret '$secret' leaked into app storage or logcat!" >&2
    grep -a -n -F "$secret" "$TMP_AUDIT"/* >&2 || true
    exit 1
  fi
done
echo "Confirmed zero cleartext leakage in report, SQLite DB, prefs, and app logcat (API $API_LEVEL)."

# 6. Capture screenshots of the Vietnamese screen
adb shell am start -W -n "${PKG}/.MainActivity"
sleep 2
adb exec-out screencap -p > "${SCREENSHOT_DIR}/screenshot-api${API_LEVEL}.png"
if [[ ! -s "${SCREENSHOT_DIR}/screenshot-api${API_LEVEL}.png" ]]; then
  echo "::error::Failed to capture screenshot on API $API_LEVEL" >&2
  exit 1
fi

if [[ "$API_LEVEL" == "35" || "$API_LEVEL" == "36" ]]; then
  adb shell settings put system font_scale 2.0 || true
  adb shell am start -W -f 0x10008000 -n "${PKG}/.MainActivity"
  sleep 2
  adb exec-out screencap -p > "${SCREENSHOT_DIR}/screenshot-api${API_LEVEL}-font200.png"
  adb shell settings put system font_scale 1.0 || true
fi

# 7. Install version 2 over version 1 and verify listener reconnects and records APP_UPDATED + shade
echo "=== Upgrading debug v1 -> v2 (API $API_LEVEL) ==="
adb install -r "$DEBUG_V2"

wait_for_report_pattern "APP_UPDATED detail=v1->v2" 35
wait_for_report_pattern "App: 2\.0\.0-debug \(code 2," 20
wait_for_report_pattern "shade=1" 20

# Post a new notification on v2 to verify live capture works after update
adb shell 'cmd notification post -t "TPBank SECRET_V2" SECRET_TAG_V2 "Thanh toan 250.000 thanh cong SECRET_V2_BODY"'
wait_for_report_pattern "NOTIFICATION pkg=com\.android\.shell .* title=1\(16\) text=1\(44\) .* amount=1" 20

# Ensure v2 notification text also did not leak
adb exec-out run-as "$PKG" cat files/debug_report.txt > "$TMP_AUDIT/debug_report_v2.txt"
adb exec-out run-as "$PKG" cat databases/probe.db > "$TMP_AUDIT/probe_v2.db"
for secret in "SECRET_V2" "SECRET_TAG_V2" "SECRET_V2_BODY" "250.000"; do
  if grep -a -F "$secret" "$TMP_AUDIT/debug_report_v2.txt" "$TMP_AUDIT/probe_v2.db" >/dev/null 2>&1; then
    echo "::error::PRIVACY VIOLATION on v2 (API $API_LEVEL): secret '$secret' leaked!" >&2
    exit 1
  fi
done
echo "Confirmed v1 -> v2 upgrade reconnected, read shade, captured new notification, and leaked zero text."

# 8. Also verify the shared signed release v1 and release v2 install and upgrade cleanly over each other
echo "=== Verifying shared signed release v1 -> v2 install & upgrade (API $API_LEVEL) ==="
adb uninstall "$PKG"
adb install "$RELEASE_V1"
adb shell cmd notification allow_listener "$LISTENER"
adb shell am start -W -n "${PKG}/.MainActivity"
sleep 2
adb install -r "$RELEASE_V2"
adb shell am start -W -n "${PKG}/.MainActivity"
sleep 2
RELEASE_VC="$(adb shell dumpsys package "$PKG" | grep -m 1 'versionCode=' | tr -d '\r')"
echo "Installed release package info: $RELEASE_VC"
if [[ "$RELEASE_VC" != *"versionCode=2"* ]]; then
  echo "::error::Expected release versionCode=2 after upgrade, got: $RELEASE_VC" >&2
  exit 1
fi

echo "=== Emulator test PASSED (API $API_LEVEL) ==="
