package com.nvnlab.coincrew.probe

import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class OtpDetectorTest {

    private fun locateRepoFile(relativePath: String): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            val candidate = File(dir, relativePath)
            if (candidate.isFile) return candidate
            dir = dir.parentFile
        }
        error("Could not locate $relativePath walking up from ${System.getProperty("user.dir")}")
    }

    private fun unescapeJsSingleQuoted(raw: String): String {
        val sb = StringBuilder(raw.length)
        var i = 0
        while (i < raw.length) {
            val c = raw[i]
            if (c == '\\' && i + 1 < raw.length) {
                when (val next = raw[i + 1]) {
                    'n' -> {
                        sb.append('\n')
                        i += 2
                    }
                    'r' -> {
                        sb.append('\r')
                        i += 2
                    }
                    't' -> {
                        sb.append('\t')
                        i += 2
                    }
                    '\'' -> {
                        sb.append('\'')
                        i += 2
                    }
                    '\\' -> {
                        sb.append('\\')
                        i += 2
                    }
                    'u' -> {
                        if (i + 6 <= raw.length) {
                            val code = raw.substring(i + 2, i + 6).toInt(16)
                            sb.append(code.toChar())
                            i += 6
                        } else {
                            sb.append(c)
                            i += 1
                        }
                    }
                    else -> {
                        sb.append(next)
                        i += 2
                    }
                }
            } else {
                sb.append(c)
                i += 1
            }
        }
        return sb.toString()
    }

    @Test
    fun matchesAllPositiveOtpCasesFromExistingTest() {
        val positives = listOf(
            "Ma OTP cua ban la 482913. Khong cung cap cho bat ky ai",
            "Mã xác thực: 1234",
            "Your verification code is 99887766",
            "VCB: Smart OTP 551122 de xac thuc giao dich",
            "Ma xac thuc 123456",
            "Ma xac nhan giao dich: 774411",
            "482913 la ma OTP cua ban, het han sau 3 phut",
            "Ma bi mat cua ban la 123456. Khong cung cap cho bat ky ai.",
            "Mã kích hoạt: 4321. Không cung cấp cho người khác.",
            "Security code: 987654. Do not share this with anyone.",
        )
        for (text in positives) {
            assertTrue("Expected OTP=true for: $text", OtpDetector.isOneTimeCode(text))
        }
    }

    @Test
    fun rejectsAllNegativeCasesFromExistingTest() {
        val negatives = listOf(
            "VCB: TK 0071000123456 -500000 VND luc 10:20 09/12. ND: GRAB FOOD. Khong cung cap ma OTP cho bat ky ai.",
            "So du TK 1234 thay doi -1.250.000VND. Canh bao: khong chia se OTP.",
            "TK 1234xxx5678 -500,000VND luc 10:20. SD 2,000,000VND. ND: thanh toan ma giao dich 123456",
            "Ma giao dich thanh toan don hang cua quy khach rat dai 123456. Khong cung cap thong tin.",
            "Khong cung cap thong tin tai khoan cho bat ky ai.",
        )
        for (text in negatives) {
            assertFalse("Expected OTP=false for: $text", OtpDetector.isOneTimeCode(text))
        }
    }

    @Test
    fun rejectsEveryPaymentSampleInCaptureSamplesFixture() {
        val samplesFile = locateRepoFile("libs/api/domain/src/capture/__fixtures__/samples.ts")
        val content = samplesFile.readText(Charsets.UTF_8)

        val blockRegex = Regex(
            """id:\s*'([^']+)',[\s\S]*?text:\s*'((?:\\.|[^'\\])*)',[\s\S]*?expect:\s*\{([\s\S]*?)\}""",
        )

        var paymentCount = 0
        var otpSampleChecked = false

        for (match in blockRegex.findAll(content)) {
            val id = match.groupValues[1]
            val text = unescapeJsSingleQuoted(match.groupValues[2])
            val expectBody = match.groupValues[3]
            val isNotPayment = expectBody.contains("notPayment: true")

            if (!isNotPayment) {
                paymentCount += 1
                assertFalse("Payment sample $id must not match OTP", OtpDetector.isOneTimeCode(text))
            } else if (id == "vcb-otp-verbatim") {
                otpSampleChecked = true
                assertTrue("OTP sample $id must match OTP", OtpDetector.isOneTimeCode(text))
            }
        }

        assertTrue("Expected >= 40 payment samples in samples.ts, parsed $paymentCount", paymentCount >= 40)
        assertTrue("Expected vcb-otp-verbatim sample to be checked", otpSampleChecked)
    }

    @Test
    fun handlesSpecSection4BoundaryCases() {
        // Accents and đ
        assertTrue(OtpDetector.isOneTimeCode("Mã xác nhận giao dịch để thanh toán: 654321"))
        assertTrue(OtpDetector.isOneTimeCode("Đừng chia sẻ: Mã xác thực 1234"))

        // 3 / 4 / 8 / 9 digits
        assertFalse(OtpDetector.isOneTimeCode("Ma OTP 123"))
        assertTrue(OtpDetector.isOneTimeCode("Ma OTP 1234"))
        assertTrue(OtpDetector.isOneTimeCode("Ma OTP 12345678"))
        assertFalse(OtpDetector.isOneTimeCode("Ma OTP 123456789"))

        // Exactly 25 vs 26 chars between cue and code
        val pad25 = " ".repeat(25)
        val pad26 = " ".repeat(26)
        assertTrue(OtpDetector.isOneTimeCode("otp${pad25}123456"))
        assertFalse(OtpDetector.isOneTimeCode("otp${pad26}123456"))
        assertTrue(OtpDetector.isOneTimeCode("123456${pad25}otp"))
        assertFalse(OtpDetector.isOneTimeCode("123456${pad26}otp"))

        // Amount 500.000 / 500,000 is not an OTP
        assertFalse(OtpDetector.isOneTimeCode("otp 500.000 VND"))
        assertFalse(OtpDetector.isOneTimeCode("500,000 otp"))

        // No-break space \u00A0
        assertTrue(OtpDetector.isOneTimeCode("ma\u00A0otp\u00A0482913"))

        // Supplementary-plane emoji counts as 2 UTF-16 code units like JS
        val twelveEmoji = "\uD83D\uDD12".repeat(12) // 24 UTF-16 units
        val thirteenEmoji = "\uD83D\uDD12".repeat(13) // 26 UTF-16 units
        assertTrue(OtpDetector.isOneTimeCode("otp${twelveEmoji} 123456")) // 25 units
        assertFalse(OtpDetector.isOneTimeCode("otp${thirteenEmoji}123456")) // 26 units

        // Full-width digits must not match [0-9]
        assertFalse(OtpDetector.isOneTimeCode("Ma OTP １２３４５６"))
    }
}
