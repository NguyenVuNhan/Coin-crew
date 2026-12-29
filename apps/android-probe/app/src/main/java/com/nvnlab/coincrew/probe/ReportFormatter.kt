package com.nvnlab.coincrew.probe

import java.text.SimpleDateFormat
import java.util.Date
import java.util.Locale
import java.util.TimeZone

data class ReportMetadata(
    val generatedAtMs: Long,
    val deviceModel: String,
    val androidVersion: String,
    val androidSdk: Int,
    val appVersionName: String,
    val appVersionCode: Long,
    val appId: String,
    val timeZoneId: String,
    val timeZoneOffsetMinutes: Int,
    val notificationAccessEnabled: Boolean,
    val listenerConnected: Boolean,
    val totalStoredEvents: Int,
)

object ReportFormatter {
    const val MAX_REPORT_EVENTS = 500
    const val MAX_STORED_EVENTS = 2000

    fun format(
        metadata: ReportMetadata,
        countsPerApp: List<AppCount>,
        matchedLauncherApps: List<InstalledLauncherApp>,
        newestEvents: List<ProbeEvent>,
    ): String {
        val sb = StringBuilder(4096)
        sb.appendLine("=== CoinCrew Thu - Bao cao ===")
        sb.appendLine("Generated: ${formatUtcIso(metadata.generatedAtMs)}")
        sb.appendLine("Device: ${metadata.deviceModel}")
        sb.appendLine("Android: ${metadata.androidVersion} (API ${metadata.androidSdk})")
        sb.appendLine("App: ${metadata.appVersionName} (code ${metadata.appVersionCode}, id ${metadata.appId})")
        sb.appendLine("Timezone: ${metadata.timeZoneId} (${formatOffset(metadata.timeZoneOffsetMinutes)})")
        sb.appendLine("NotificationAccess: ${if (metadata.notificationAccessEnabled) "ON" else "OFF"}")
        sb.appendLine("ListenerConnected: ${if (metadata.listenerConnected) "YES" else "NO"}")
        sb.appendLine("TotalStoredEvents: ${metadata.totalStoredEvents} (max $MAX_STORED_EVENTS, showing newest up to $MAX_REPORT_EVENTS)")
        sb.appendLine()

        sb.appendLine("--- Totals per app ---")
        if (countsPerApp.isEmpty()) {
            sb.appendLine("(none)")
        } else {
            for (item in countsPerApp) {
                val friendly = ProbeAppRegistry.displayNameFor(item.pkg)
                sb.appendLine("${item.pkg} ($friendly): ${item.count}")
            }
        }
        sb.appendLine()

        sb.appendLine("--- Matched installed launcher apps ---")
        if (matchedLauncherApps.isEmpty()) {
            sb.appendLine("(none)")
        } else {
            for (app in matchedLauncherApps) {
                sb.appendLine("${app.label} | ${app.pkg}")
            }
        }
        sb.appendLine()

        val limited = newestEvents.take(MAX_REPORT_EVENTS)
        sb.appendLine("--- Events (newest first, ${limited.size}/${metadata.totalStoredEvents}) ---")
        if (limited.isEmpty()) {
            sb.appendLine("(none)")
        } else {
            for (event in limited) {
                sb.appendLine(formatEventLine(event))
            }
        }
        return sb.toString()
    }

    internal fun formatEventLine(e: ProbeEvent): String {
        val ts = formatUtcIso(e.recordedAtMs)
        return if (e.type == ProbeEventType.NOTIFICATION) {
            val postIso = e.postTimeMs?.let { formatUtcIso(it) } ?: "none"
            buildString {
                append("#${e.id} $ts NOTIFICATION")
                append(" pkg=${e.pkg ?: "unknown"}")
                append(" post=$postIso")
                append(" shade=${b(e.fromShade)}")
                append(" title=${b(e.hasTitle)}(${e.titleLen})")
                append(" text=${b(e.hasText)}(${e.textLen})")
                append(" bigText=${b(e.hasBigText)}(${e.bigTextLen})")
                append(" lines=${b(e.hasTextLines)}(${e.textLinesCount}/${e.textLinesLen})")
                append(" template=${e.templateClass ?: "none"}")
                append(" groupSummary=${b(e.isGroupSummary)}")
                append(" ongoing=${b(e.isOngoing)}")
                append(" cat=${e.category ?: "none"}")
                append(" sameKey=${b(e.sameKeyBefore)}")
                append(" sameText2m=${b(e.sameTextWithin2m)}")
                append(" hidden=${b(e.looksHidden)}(len=${e.hiddenLen},sameTitle=${b(e.sameHiddenTitle)},sameText=${b(e.sameHiddenText)})")
                append(" otp=${b(e.matchesOtp)}")
                append(" amount=${b(e.hasAmountPattern)}")
            }
        } else {
            val suffix = if (!e.detail.isNullOrBlank()) " detail=${e.detail}" else ""
            "#${e.id} $ts ${e.type.name}$suffix"
        }
    }

    private fun b(value: Boolean): String = if (value) "1" else "0"

    internal fun formatUtcIso(epochMs: Long): String {
        val sdf = SimpleDateFormat("yyyy-MM-dd'T'HH:mm:ss.SSS'Z'", Locale.US)
        sdf.timeZone = TimeZone.getTimeZone("UTC")
        return sdf.format(Date(epochMs))
    }

    internal fun formatOffset(offsetMinutes: Int): String {
        val sign = if (offsetMinutes >= 0) "+" else "-"
        val abs = kotlin.math.abs(offsetMinutes)
        val hours = abs / 60
        val mins = abs % 60
        return String.format(Locale.US, "UTC%s%02d:%02d", sign, hours, mins)
    }
}
