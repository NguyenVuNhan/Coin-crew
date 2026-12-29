package com.nvnlab.coincrew.probe

import java.text.Normalizer
import java.util.Locale

/**
 * Port of foldVi (libs/shared/capture/src/capture/tokens.ts) and
 * isOneTimeCode (libs/api/domain/src/capture/otp.ts).
 *
 * Uses explicit ASCII boundaries, [0-9], explicit JS whitespace classes, Locale.ROOT,
 * and replaces supplementary-plane code points with 2 BMP placeholders so JVM and Android
 * ICU regex engines match JavaScript's UTF-16 semantics (spec section 4).
 */
object OtpDetector {
    private val OTP_CUES = listOf(
        "smart otp",
        "ma xac thuc",
        "ma xac nhan",
        "ma otp",
        "verification code",
        "otp",
    )

    // Explicit JS \s character class
    private const val JS_WS =
        "[ \\t\\n\\r\\u000B\\u000C\\u00A0\\uFEFF\\u1680\\u2000-\\u200A\\u2028\\u2029\\u202F\\u205F\\u3000]"

    // Explicit ASCII word boundaries matching JS \b around ASCII [A-Za-z0-9_] tokens
    private const val WB_START = "(?<![A-Za-z0-9_])"
    private const val WB_END = "(?![A-Za-z0-9_])"

    private val CUE_SRC = OTP_CUES.joinToString("|") { it.replace(" ", "$JS_WS+") }

    private val OTP_CUE_RE = Regex("$WB_START(?:$CUE_SRC)$WB_END")

    private val CUE_THEN_CODE_RE = Regex(
        "$WB_START(?:$CUE_SRC)$WB_END[^0-9]{0,25}?$WB_START[0-9]{4,8}$WB_END(?![.,][0-9])",
    )

    private val CODE_THEN_CUE_RE = Regex(
        "(?<![.,0-9])$WB_START[0-9]{4,8}$WB_END(?![.,][0-9])[^0-9]{0,25}?$WB_START(?:$CUE_SRC)$WB_END",
    )

    private val DO_NOT_SHARE_RE = Regex(
        "$WB_START(?:khong cung cap|do not share)$WB_END",
    )

    // After normalizeForJsRegex every code unit is in BMP, so [\u0000-\uFFFF] matches JS [\s\S].
    private val NEAR_CODE_RE = Regex(
        "$WB_START(?:ma|code|otp)$WB_END[\\u0000-\\uFFFF]{0,20}?$WB_START[0-9]{4,8}$WB_END",
    )

    fun foldVi(s: String): String {
        val nfd = Normalizer.normalize(s, Normalizer.Form.NFD)
        val sb = StringBuilder(nfd.length)
        for (ch in nfd) {
            if (ch in '\u0300'..'\u036f') continue
            when (ch) {
                'đ', 'Đ' -> sb.append('d')
                else -> sb.append(ch)
            }
        }
        return sb.toString().lowercase(Locale.ROOT)
    }

    internal fun normalizeForJsRegex(folded: String): String {
        val sb = StringBuilder(folded.length)
        var i = 0
        while (i < folded.length) {
            val c = folded[i]
            if (Character.isHighSurrogate(c) && i + 1 < folded.length && Character.isLowSurrogate(folded[i + 1])) {
                sb.append('\uFFFD')
                sb.append('\uFFFD')
                i += 2
            } else {
                sb.append(c)
                i += 1
            }
        }
        return sb.toString()
    }

    fun isOneTimeCode(text: String): Boolean {
        val folded = normalizeForJsRegex(foldVi(text))
        if (OTP_CUE_RE.containsMatchIn(folded) &&
            (CUE_THEN_CODE_RE.containsMatchIn(folded) || CODE_THEN_CUE_RE.containsMatchIn(folded))
        ) {
            return true
        }
        if (DO_NOT_SHARE_RE.containsMatchIn(folded) && NEAR_CODE_RE.containsMatchIn(folded)) {
            return true
        }
        return false
    }
}
