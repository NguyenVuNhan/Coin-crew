package com.nvnlab.coincrew.probe

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class ReportFormatterTest {

    @Test
    fun formatsMetadataTotalsAppsAndCapsAt500Events() {
        val metadata = ReportMetadata(
            generatedAtMs = 1_766_976_000_000L,
            deviceModel = "Samsung SM-S928B",
            androidVersion = "15",
            androidSdk = 35,
            appVersionName = "1.0.0",
            appVersionCode = 1L,
            appId = "com.nvnlab.coincrew.probe",
            timeZoneId = "Asia/Ho_Chi_Minh",
            timeZoneOffsetMinutes = 420,
            notificationAccessEnabled = true,
            listenerConnected = true,
            totalStoredEvents = 650,
        )

        val events = (650 downTo 1).map { i ->
            ProbeEvent(
                id = i.toLong(),
                type = ProbeEventType.APP_OPENED,
                recordedAtMs = 1_766_976_000_000L + i * 1000L,
            )
        }

        val report = ReportFormatter.format(
            metadata = metadata,
            countsPerApp = listOf(AppCount("com.VCB", 4)),
            matchedLauncherApps = listOf(InstalledLauncherApp("VCB Digibank", "com.VCB")),
            newestEvents = events,
        )

        assertTrue(report.contains("Device: Samsung SM-S928B"))
        assertTrue(report.contains("Android: 15 (API 35)"))
        assertTrue(report.contains("App: 1.0.0 (code 1, id com.nvnlab.coincrew.probe)"))
        assertTrue(report.contains("Timezone: Asia/Ho_Chi_Minh (UTC+07:00)"))
        assertTrue(report.contains("com.VCB (VCB Digibank): 4"))
        assertTrue(report.contains("VCB Digibank | com.VCB"))
        assertTrue(report.contains("--- Events (newest first, 500/650) ---"))
        assertTrue(report.contains("#650 "))
        assertTrue(report.contains("#151 "))
        assertFalse(report.contains("#150 "))
    }
}
