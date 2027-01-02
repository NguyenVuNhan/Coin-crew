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

PKG="com.nvnlab.coincrew.trial"
LISTENER="${PKG}/${PKG}.TrialNotificationListenerService"
mkdir -p "$SCREENSHOT_DIR"

read_report() {
  adb shell dumpsys activity service "$LISTENER" 2>/dev/null \
    | tr -d '\r' \
    | awk '/=== COINCREW_TRIAL_REPORT_START ===/{flag=1;next}/=== COINCREW_TRIAL_REPORT_END ===/{flag=0}flag' \
    || true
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
  echo "--- Last dumpsys report ---" >&2
  read_report >&2
  return 1
}

find_sandbox_pids() {
  adb shell ps -A -o PID,NAME 2>/dev/null \
    | tr -d '\r' \
    | grep -Ei 'sandboxed_process|javascriptengine|js_sandbox' \
    | awk '$1 ~ /^[0-9]+$/ && $1 > 100 {print $1}' \
    || true
}

echo "=== Emulator test starting (API $API_LEVEL) ==="
adb wait-for-device
adb shell wm dismiss-keyguard || true
adb logcat -c || true

echo "--- Emulator WebView provider (API $API_LEVEL) ---"
adb shell dumpsys webviewupdate 2>/dev/null | tr -d '\r' | head -n 20 || true

# 1. Install debug v1
adb uninstall "$PKG" >/dev/null 2>&1 || true
adb install -r "$DEBUG_V1"

# 2. Allow listener, open app, capture screenshot, then send app to background (HOME)
adb shell cmd notification allow_listener "$LISTENER"
adb shell am start -W -n "${PKG}/.MainActivity"
wait_for_report_pattern "LISTENER_CONNECTED" 30
wait_for_report_pattern "APP_OPENED" 15
adb exec-out screencap -p > "${SCREENSHOT_DIR}/trial-api${API_LEVEL}-main.png"

INITIAL_REPORT="$(read_report)"
JS_SUPPORTED="0"
if grep -q "JavaScriptSandbox.isSupported: YES" <<< "$INITIAL_REPORT"; then
  JS_SUPPORTED="1"
fi
echo "API $API_LEVEL JavaScriptSandbox.isSupported=$JS_SUPPORTED"

# API 35 MUST support JavaScriptSandbox. API 30 stock emulator images bundle WebView < 105.
if [[ "$API_LEVEL" -ge 35 && "$JS_SUPPORTED" != "1" ]]; then
  echo "::error::Expected JavaScriptSandbox.isSupported=YES on API $API_LEVEL" >&2
  echo "$INITIAL_REPORT" >&2
  exit 1
fi

adb shell input keyevent HOME
sleep 2

# 3. Post shell notification with app in the background
adb shell 'cmd notification post -t "VCB SECRET_TITLE_1" SECRET_TAG_PAY "Số dư TK VCB 0011000123456 -150,000 VND lúc 27-10-2026 12:30:05. Số dư 1,200,000 VND. Ref 5123. ND: SECRET_PAYEE_ALPHA"'

if [[ "$JS_SUPPORTED" == "1" ]]; then
  wait_for_report_pattern "READ pkg=com\.android\.shell case=1 equal=1 " 30

  REPORT="$(read_report)"
  echo "--- Report after background read (API $API_LEVEL) ---"
  echo "$REPORT"

  if ! grep -Eq "READ pkg=com\.android\.shell case=1 equal=1 .* err=none .* real\(amt=1,dir=1,end=1,date=1,shop=1,notPay=0,otp=0,big=0\)" <<< "$REPORT"; then
    echo "::error::First background read facts did not match expected values (API $API_LEVEL)" >&2
    exit 1
  fi

  # 4. Kill the JavaScriptSandbox isolated process and expect the next read to recover and succeed
  SANDBOX_PIDS="$(find_sandbox_pids)"
  echo "Found sandbox PIDs before kill (API $API_LEVEL): ${SANDBOX_PIDS:-none}"
  if [[ -z "$SANDBOX_PIDS" ]]; then
    echo "::error::No JavaScriptSandbox process found to kill (API $API_LEVEL)" >&2
    adb shell ps -A | tr -d '\r' | head -n 60 >&2
    exit 1
  fi

  adb root >/dev/null 2>&1 || true
  adb wait-for-device
  for pid in $SANDBOX_PIDS; do
    adb shell kill -9 "$pid" || true
  done
  adb unroot >/dev/null 2>&1 || true
  adb wait-for-device
  sleep 2

  # Post second notification (BigText OTP) after killing sandbox -> expect case=2 equal=1 and retry=1
  adb shell 'cmd notification post -S bigtext --bigtext "Ma OTP cua ban la 482913. Khong cung cap cho bat ky ai." -t "OTP SECRET_TITLE_2" SECRET_TAG_OTP "Thong bao bao mat"'

  wait_for_report_pattern "READ pkg=com\.android\.shell case=2 equal=1 " 30

  REPORT_AFTER_KILL="$(read_report)"
  echo "--- Report after killed sandbox recovery (API $API_LEVEL) ---"
  echo "$REPORT_AFTER_KILL"

  if ! grep -Eq "READ pkg=com\.android\.shell case=2 equal=1 .* retry=1 err=none .* real\(amt=0,dir=0,end=0,date=0,shop=0,notPay=1,otp=1,big=1\)" <<< "$REPORT_AFTER_KILL"; then
    echo "::error::Killed sandbox recovery did not match expected facts (API $API_LEVEL)" >&2
    exit 1
  fi

  # Post third notification (Google Wallet style) -> expect case=3 equal=1 retry=0
  adb shell 'cmd notification post -t "PHO HOA" SECRET_TAG_WALLET "₫150,000 with Visa ••1234"'
  wait_for_report_pattern "READ pkg=com\.android\.shell case=3 equal=1 " 30
else
  # Stock API 30 emulator image bundles an older WebView (<105): verify graceful SandboxNotSupported handling
  wait_for_report_pattern "READ pkg=com\.android\.shell case=1 equal=0 .* err=SandboxNotSupported " 30
  echo "--- Report on API $API_LEVEL (WebView lacks JavaScriptSandbox) ---"
  read_report
fi

# 4b. All 30 phone test messages: each is read once, compared with Node's result for its own text, then dismissed
MESSAGES="$(dirname "$0")/phone-messages.json"
while IFS= read -r post_cmd; do
  adb shell "$post_cmd" </dev/null >/dev/null
  sleep 1
done < <(node -e '
  for (const m of JSON.parse(require("fs").readFileSync(process.argv[1], "utf8")))
    console.log(`cmd notification post -t \x27${m.title}\x27 ${m.tag} \x27${m.text}\x27`);
' "$MESSAGES")
wait_for_report_pattern "test=S6_5 same=" 60
sleep 3
REPORT_30="$(read_report)"
grep "test=S" <<< "$REPORT_30" || true
if [[ "$(grep -c 'test=S[1-6]_[1-5] ' <<< "$REPORT_30")" != "30" ]]; then
  echo "::error::Expected exactly 30 test reads (API $API_LEVEL)" >&2
  exit 1
fi
echo "Hidden by Android (API $API_LEVEL): $(grep -c 'test=S.* hidden=1' <<< "$REPORT_30" || true)"
# Every text either gives Node's result or was replaced by Android itself before it arrived
if [[ "$JS_SUPPORTED" == "1" && "$(grep -Ec 'equal=1 .*err=none .*test=S[1-6]_[1-5] (same=1 .*hidden=0|same=0 .*hidden=1)' <<< "$REPORT_30")" != "30" ]]; then
  echo "::error::A test message did not give Node's result (API $API_LEVEL)" >&2
  exit 1
fi
if [[ "$JS_SUPPORTED" != "1" ]] && grep -q 'same=1' <<< "$REPORT_30"; then
  echo "::error::A failed read was reported as the same (API $API_LEVEL)" >&2
  exit 1
fi
if adb shell cmd notification list | tr -d '\r' | grep -E '\|S[1-6]_[1-5]\|'; then
  echo "::error::Test messages were not dismissed (API $API_LEVEL)" >&2
  exit 1
fi

# 4c. Android groups several messages of one app under an empty summary; that summary must not count as a read
BEFORE="$(grep -c 'test=none' <<< "$REPORT_30" || true)"
for i in 1 2 3 4 5 6; do
  adb shell "cmd notification post -t 'Other $i' OTHER_$i 'Made-up text $i'" >/dev/null
  sleep 1
done
sleep 5
AFTER="$(read_report | grep -c 'test=none' || true)"
adb shell cmd notification list | tr -d '\r' | grep 'com.android.shell' || true
if [[ "$((AFTER - BEFORE))" != "6" ]]; then
  echo "::error::Expected 6 more reads, got $((AFTER - BEFORE)) (API $API_LEVEL)" >&2
  exit 1
fi

# 5. Hard privacy audit: ZERO cleartext secrets in DB, SharedPreferences, report, or app logcat
TMP_AUDIT="$(mktemp -d)"
trap 'rm -rf "$TMP_AUDIT"' EXIT

read_report > "$TMP_AUDIT/report.txt"
adb exec-out run-as "$PKG" cat databases/trial.db > "$TMP_AUDIT/trial.db"
adb exec-out run-as "$PKG" cat shared_prefs/trial_meta.xml > "$TMP_AUDIT/trial_meta.xml" 2>/dev/null || true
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
  "150,000"
  "1,200,000"
  "PHO HOA"
  "SECRET_TAG_WALLET"
  "Trial S1"
  "HIGHLANDS"
  "551122"
  "OTHER_1"
)

for secret in "${FORBIDDEN_SECRETS[@]}"; do
  if grep -aFq "$secret" "$TMP_AUDIT/report.txt" "$TMP_AUDIT/trial.db" "$TMP_AUDIT/trial_meta.xml" "$TMP_AUDIT/app_logcat.txt" 2>/dev/null; then
    echo "::error::FORBIDDEN CLEARTEXT SECRET FOUND ON DEVICE: '$secret' (API $API_LEVEL)" >&2
    exit 1
  fi
done
echo "Privacy audit passed: zero cleartext secrets in report, DB, prefs, or logcat."

# 6. Verify release APK v1 -> v2 upgrade and dumpsys reading WITHOUT ever opening the app
adb uninstall "$PKG" >/dev/null 2>&1 || true
adb install -r "$RELEASE_V1"
adb shell cmd notification allow_listener "$LISTENER"
wait_for_report_pattern "LISTENER_CONNECTED" 30

# App was NEVER opened; post shell notification and verify act=-1s
adb shell 'cmd notification post -t "VCB Test" REL_TAG_1 "Số dư TK VCB 0011000123456 -150,000 VND lúc 27-10-2026 12:30:05. Số dư 1,200,000 VND. ND: TEST SHOP"'
if [[ "$JS_SUPPORTED" == "1" ]]; then
  wait_for_report_pattern "READ pkg=com\.android\.shell case=1 equal=1 .* state\(act=-1s," 30
else
  wait_for_report_pattern "READ pkg=com\.android\.shell case=1 equal=0 .* err=SandboxNotSupported state\(act=-1s," 30
fi

# Upgrade in-place from release v1 to release v2 without opening the app
adb install -r "$RELEASE_V2"
wait_for_report_pattern "App: 2\.0\.0 \(code 2," 30
wait_for_report_pattern "APP_UPDATED v1->v2" 30

adb shell 'cmd notification post -t "VCB Test 2" REL_TAG_2 "Số dư TK VCB 0011000123456 -150,000 VND lúc 27-10-2026 12:30:05. Số dư 1,200,000 VND. ND: TEST SHOP 2"'
if [[ "$JS_SUPPORTED" == "1" ]]; then
  wait_for_report_pattern "READ pkg=com\.android\.shell case=2 equal=1 .* state\(act=-1s," 30
else
  wait_for_report_pattern "READ pkg=com\.android\.shell case=2 equal=0 .* err=SandboxNotSupported state\(act=-1s," 30
fi

echo "=== Emulator test PASSED on API $API_LEVEL ==="
