package com.nvnlab.coincrew.trial

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class TrialReportMetadata(
    val generatedAtMs: Long,
    val androidVersion: String,
    val androidSdk: Int,
    val appVersionName: String,
    val appVersionCode: Long,
    val appId: String,
    val timeZoneId: String,
    val jsSandboxSupported: Boolean,
    val notificationAccessEnabled: Boolean,
    val listenerConnected: Boolean,
    val totalStoredEvents: Int,
)

/**
 * Facts-only plain-text report formatter.
 * Deliberately omits phone model, notification text, lengths of names, and amounts.
 */
object TrialReportFormatter {
    fun format(
        meta: TrialReportMetadata,
        counts: List<AppReadCount>,
        events: List<TrialEvent>,
    ): String {
        val sb = StringBuilder()
        sb.appendLine("CoinCrew Reader Trial Report (facts only)")
        sb.appendLine("Generated: ${formatTimestamp(meta.generatedAtMs, meta.timeZoneId)}")
        sb.appendLine("Android: ${meta.androidVersion} (SDK ${meta.androidSdk})")
        sb.appendLine("App: ${meta.appVersionName} (code ${meta.appVersionCode}, ${meta.appId})")
        sb.appendLine("JavaScriptSandbox.isSupported: ${if (meta.jsSandboxSupported) "YES" else "NO"}")
        sb.appendLine("NotificationAccess: ${if (meta.notificationAccessEnabled) "ON" else "OFF"}")
        sb.appendLine("ListenerConnected: ${if (meta.listenerConnected) "YES" else "NO"}")
        sb.appendLine("StoredEvents: ${meta.totalStoredEvents}")
        sb.appendLine()

        sb.appendLine("Counts per app:")
        if (counts.isEmpty()) {
            sb.appendLine("  (none)")
        } else {
            for (c in counts) {
                sb.appendLine("  ${c.pkg} (${TrialAppRegistry.displayNameFor(c.pkg)}): ${c.count}")
            }
        }
        sb.appendLine()

        sb.appendLine("Events (${events.size}):")
        for (ev in events) {
            sb.appendLine(formatEventLine(ev, meta.timeZoneId))
        }
        return sb.toString().trimEnd()
    }

    fun formatEventLine(ev: TrialEvent, timeZoneId: String): String {
        val ts = formatTimestamp(ev.recordedAtMs, timeZoneId)
        if (ev.type != TrialEventType.READ) {
            val detailPart = if (!ev.detail.isNullOrBlank()) " ${ev.detail}" else ""
            return "$ts ${ev.type.name}$detailPart"
        }

        val stateStr = ev.appState?.let { s ->
            "state(act=${s.sinceActivitySec}s,proc=${s.sinceProcSec}s,boot=${s.sinceBootSec}s,scr=${if (s.screenOn) "on" else "off"},idle=${if (s.deviceIdle) 1 else 0})"
        } ?: "state(none)"

        val realStr = ev.realFacts?.let { f ->
            "real(amt=${b(f.amount)},dir=${b(f.direction)},end=${b(f.ending)},date=${b(f.date)},shop=${b(f.shop)},notPay=${b(f.notPayment)},otp=${b(f.otp)},big=${b(f.bigText)})"
        } ?: "real(none)"

        val errStr = ev.errorClass?.takeIf { it.isNotBlank() } ?: "none"
        return buildString {
            append(ts)
            append(" READ")
            append(" pkg=").append(ev.pkg ?: "unknown")
            append(" case=").append(ev.caseIndex ?: 0)
            append(" equal=").append(b(ev.caseEqual == true))
            append(" ms=").append(ev.caseMs ?: -1L)
            append(" realMs=").append(ev.realMs ?: -1L)
            append(" retry=").append(b(ev.retried == true))
            append(" err=").append(errStr)
            append(' ').append(stateStr)
            append(' ').append(realStr)
            if (!ev.detail.isNullOrBlank()) append(' ').append(ev.detail)
        }
    }

    private fun b(v: Boolean): Int = if (v) 1 else 0

    private fun formatTimestamp(epochMs: Long, timeZoneId: String): String {
        val fmt = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ssXXX", Locale.US)
        fmt.timeZone = TimeZone.getTimeZone(timeZoneId)
        return fmt.format(Date(epochMs))
    }
}
