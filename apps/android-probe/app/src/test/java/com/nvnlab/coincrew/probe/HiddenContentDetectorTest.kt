package com.nvnlab.coincrew.probe

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class HiddenContentDetectorTest {

    @Test
    fun detectsEnglishAndVietnamesePlaceholdersAndComparesWithPreviousHidden() {
        val salt = "0123456789abcdef"
        val detector = HiddenContentDetector { value -> SaltedHasher.sha256Hex(salt, value) }

        val normal = detector.evaluate(
            title = "VCB Digibank",
            text = "So du TK 1234 -50,000 VND",
            bigText = null,
            textLines = emptyList(),
        )
        assertFalse(normal.looksHidden)
        assertEquals(0, normal.hiddenLen)
        assertFalse(normal.sameTitleAsPrevHidden)
        assertFalse(normal.sameTextAsPrevHidden)

        val firstHiddenText = "Sensitive notification content hidden"
        val firstHidden = detector.evaluate(
            title = "VCB Digibank",
            text = firstHiddenText,
            bigText = null,
            textLines = emptyList(),
        )
        assertTrue(firstHidden.looksHidden)
        assertEquals(firstHiddenText.length, firstHidden.hiddenLen)
        assertFalse(firstHidden.sameTitleAsPrevHidden)
        assertFalse(firstHidden.sameTextAsPrevHidden)

        val secondHidden = detector.evaluate(
            title = "VCB Digibank",
            text = firstHiddenText,
            bigText = null,
            textLines = emptyList(),
        )
        assertTrue(secondHidden.looksHidden)
        assertEquals(firstHiddenText.length, secondHidden.hiddenLen)
        assertTrue(secondHidden.sameTitleAsPrevHidden)
        assertTrue(secondHidden.sameTextAsPrevHidden)

        val thirdHiddenDiffTitle = detector.evaluate(
            title = "ACB ONE",
            text = firstHiddenText,
            bigText = null,
            textLines = emptyList(),
        )
        assertTrue(thirdHiddenDiffTitle.looksHidden)
        assertFalse(thirdHiddenDiffTitle.sameTitleAsPrevHidden)
        assertTrue(thirdHiddenDiffTitle.sameTextAsPrevHidden)

        val viHidden = detector.evaluate(
            title = "VCB Digibank",
            text = "Đã ẩn nội dung thông báo nhạy cảm",
            bigText = null,
            textLines = emptyList(),
        )
        assertTrue(viHidden.looksHidden)
        assertEquals("Đã ẩn nội dung thông báo nhạy cảm".length, viHidden.hiddenLen)

        detector.clear()
        val afterClear = detector.evaluate(
            title = "VCB Digibank",
            text = "Đã ẩn nội dung thông báo nhạy cảm",
            bigText = null,
            textLines = emptyList(),
        )
        assertTrue(afterClear.looksHidden)
        assertFalse(afterClear.sameTitleAsPrevHidden)
        assertFalse(afterClear.sameTextAsPrevHidden)
    }
}
