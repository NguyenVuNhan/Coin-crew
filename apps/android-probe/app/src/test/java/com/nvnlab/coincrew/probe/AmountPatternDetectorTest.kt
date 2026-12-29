package com.nvnlab.coincrew.probe

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class AmountPatternDetectorTest {

    @Test
    fun detectsVietnameseAndInternationalAmountPatterns() {
        val amounts = listOf(
            "Thanh toan 500.000 thanh cong",
            "So du TK 1234 -500,000 VND",
            "TK VCB +41,884,869 VND",
            "SD TK 0011001234567 -500000 VND",
            "Giao dich: +1 VND",
            "Your card has been charged 7.30 USD",
            "Ban da thanh toan 75.000đ cho cua hang",
            "So tien: -50\u00A0000 VND",
            "So tien: - VND 45,000",
            "Highlands Coffee -75.000 ₫",
            "PS:-62.000VND",
        )
        for (sample in amounts) {
            assertTrue("Expected amount=true for: $sample", AmountPatternDetector.hasAmountPattern(sample))
        }
    }

    @Test
    fun ignoresPlainOtpsDatesAndNonAmountMessages() {
        val nonAmounts = listOf(
            "",
            "Ma OTP cua ban la 482913. Khong cung cap cho bat ky ai",
            "Quy khach vua dang nhap tren thiet bi moi luc 01:44 25/08.",
            "Sensitive notification content hidden",
            "Ma xac thuc: 123456",
            "TK 12345678 da kich hoat thanh cong",
        )
        for (sample in nonAmounts) {
            assertFalse("Expected amount=false for: $sample", AmountPatternDetector.hasAmountPattern(sample))
        }
    }
}
