package com.nvnlab.coincrew.probe

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class NotificationFactExtractorTest {

    @Test
    fun extractsAllRequiredFactsWithoutRetainingAnyCleartext() {
        val extractor = NotificationFactExtractor(inMemorySaltHex = "mem-salt")
        val seenKeys = mutableSetOf<String>()
        val checkKey: (String) -> Boolean = { hash -> !seenKeys.add(hash) }

        val secretTitle = "SECRET_TITLE_VCB_999"
        val secretText = "SECRET_BODY_NGUYEN_VAN_X -500,000 VND"
        val secretBig = "SECRET_BIG_BODY_NGUYEN_VAN_X -500,000 VND balance 9,999,000"
        val secretKey = "0|com.VCB|12345|secret-tag-abc|10001"

        val first = extractor.extract(
            input = RawNotificationInput(
                pkg = "com.VCB",
                notificationKey = secretKey,
                postTimeMs = 1_700_000_000_000L,
                receivedTimeMs = 1_700_000_000_500L,
                elapsedRealtimeMs = 10_000L,
                fromShade = false,
                hasTitle = true,
                title = secretTitle,
                hasText = true,
                text = secretText,
                hasBigText = true,
                bigText = secretBig,
                hasTextLines = true,
                textLines = listOf("line1", "line2"),
                templateClass = "android.app.Notification\$BigTextStyle",
                isGroupSummary = false,
                isOngoing = false,
                category = "msg",
            ),
            keySaltHex = "disk-salt",
            checkAndRememberKeyHash = checkKey,
        )

        assertEquals("com.VCB", first.pkg)
        assertTrue(first.hasTitle)
        assertEquals(secretTitle.length, first.titleLen)
        assertTrue(first.hasText)
        assertEquals(secretText.length, first.textLen)
        assertTrue(first.hasBigText)
        assertEquals(secretBig.length, first.bigTextLen)
        assertTrue(first.hasTextLines)
        assertEquals(2, first.textLinesCount)
        assertEquals("line1\nline2".length, first.textLinesLen)
        assertEquals("android.app.Notification\$BigTextStyle", first.templateClass)
        assertEquals("msg", first.category)
        assertFalse(first.sameKeyBefore)
        assertFalse(first.sameTextWithin2m)
        assertFalse(first.looksHidden)
        assertFalse(first.matchesOtp)
        assertTrue(first.hasAmountPattern)

        // Ensure zero cleartext secrets appear in serialized ProbeEvent or formatted line
        val serialized = first.toString() + "\n" + ReportFormatter.formatEventLine(first)
        for (secret in listOf(secretTitle, secretText, secretBig, secretKey, "500,000", "NGUYEN", "secret-tag-abc")) {
            assertFalse("Must never contain secret '$secret'", serialized.contains(secret))
        }

        // Same key & same text 30s later -> both flags true
        val repeat30s = extractor.extract(
            input = RawNotificationInput(
                pkg = "com.VCB",
                notificationKey = secretKey,
                postTimeMs = 1_700_000_030_000L,
                receivedTimeMs = 1_700_000_030_500L,
                elapsedRealtimeMs = 40_000L,
                fromShade = false,
                hasTitle = true,
                title = secretTitle,
                hasText = true,
                text = secretText,
                hasBigText = true,
                bigText = secretBig,
                hasTextLines = true,
                textLines = listOf("line1", "line2"),
                templateClass = "android.app.Notification\$BigTextStyle",
                isGroupSummary = false,
                isOngoing = false,
                category = "msg",
            ),
            keySaltHex = "disk-salt",
            checkAndRememberKeyHash = checkKey,
        )
        assertTrue(repeat30s.sameKeyBefore)
        assertTrue(repeat30s.sameTextWithin2m)

        // Same text after > 2 minutes -> sameTextWithin2m is false
        val after2m = extractor.extract(
            input = RawNotificationInput(
                pkg = "com.VCB",
                notificationKey = "0|com.VCB|99999|other|10001",
                postTimeMs = 1_700_000_200_000L,
                receivedTimeMs = 1_700_000_200_500L,
                elapsedRealtimeMs = 40_000L + NotificationFactExtractor.TWO_MINUTES_MS + 1L,
                fromShade = true,
                hasTitle = true,
                title = secretTitle,
                hasText = true,
                text = secretText,
                hasBigText = true,
                bigText = secretBig,
                hasTextLines = true,
                textLines = listOf("line1", "line2"),
                templateClass = "bad template with spaces",
                isGroupSummary = true,
                isOngoing = true,
                category = "weird category",
            ),
            keySaltHex = "disk-salt",
            checkAndRememberKeyHash = checkKey,
        )
        assertFalse(after2m.sameKeyBefore)
        assertFalse(after2m.sameTextWithin2m)
        assertTrue(after2m.fromShade)
        assertTrue(after2m.isGroupSummary)
        assertTrue(after2m.isOngoing)
        assertEquals("custom", after2m.templateClass)
        assertEquals("other", after2m.category)
    }
}
