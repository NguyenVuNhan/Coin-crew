package com.nvnlab.coincrew.probe

import java.security.MessageDigest
import java.security.SecureRandom

/**
 * Transient in-memory holder for notification fields during fact extraction only.
 * Never persisted, logged, or returned in reports.
 */
data class RawNotificationInput(
    val pkg: String,
    val notificationKey: String,
    val postTimeMs: Long,
    val receivedTimeMs: Long,
    val elapsedRealtimeMs: Long,
    val fromShade: Boolean,
    val hasTitle: Boolean,
    val title: String?,
    val hasText: Boolean,
    val text: String?,
    val hasBigText: Boolean,
    val bigText: String?,
    val hasTextLines: Boolean,
    val textLines: List<String>,
    val templateClass: String?,
    val isGroupSummary: Boolean,
    val isOngoing: Boolean,
    val category: String?,
)

object SaltedHasher {
    private val HEX = "0123456789abcdef".toCharArray()

    fun generateSaltHex(bytes: Int = 32): String {
        val buf = ByteArray(bytes)
        SecureRandom().nextBytes(buf)
        return toHex(buf)
    }

    fun sha256Hex(saltHex: String, value: String): String {
        val digest = MessageDigest.getInstance("SHA-256")
        digest.update(saltHex.toByteArray(Charsets.UTF_8))
        digest.update(0)
        digest.update(value.toByteArray(Charsets.UTF_8))
        return toHex(digest.digest())
    }

    private fun toHex(bytes: ByteArray): String {
        val out = CharArray(bytes.size * 2)
        for (i in bytes.indices) {
            val v = bytes[i].toInt() and 0xFF
            out[i * 2] = HEX[v ushr 4]
            out[i * 2 + 1] = HEX[v and 0x0F]
        }
        return String(out)
    }
}

/**
 * Pure in-memory notification fact extractor.
 * - Uses a persistent per-install salt (provided by caller) to hash notification keys for sameKeyBefore.
 * - Uses an in-memory-only session salt for 2-minute duplicate text detection and hidden-content comparison.
 * - Produces a facts-only ProbeEvent containing zero cleartext notification content.
 */
class NotificationFactExtractor(
    private var inMemorySaltHex: String = SaltedHasher.generateSaltHex(),
) {
    private val recentTextHashes = LinkedHashMap<String, Long>()
    private var hiddenDetector = HiddenContentDetector { value ->
        SaltedHasher.sha256Hex(inMemorySaltHex, value)
    }

    @Synchronized
    fun clearInMemoryState() {
        recentTextHashes.clear()
        inMemorySaltHex = SaltedHasher.generateSaltHex()
        hiddenDetector = HiddenContentDetector { value ->
            SaltedHasher.sha256Hex(inMemorySaltHex, value)
        }
    }

    @Synchronized
    fun extract(
        input: RawNotificationInput,
        keySaltHex: String,
        checkAndRememberKeyHash: (String) -> Boolean,
    ): ProbeEvent {
        val keyHash = SaltedHasher.sha256Hex(keySaltHex, input.notificationKey)
        val sameKeyBefore = checkAndRememberKeyHash(keyHash)

        val textLinesJoined = if (input.hasTextLines) input.textLines.joinToString("\n") else null
        val textLinesLen = textLinesJoined?.length ?: 0

        val allTextForAnalysis = buildList {
            if (!input.title.isNullOrEmpty()) add(input.title)
            if (!input.text.isNullOrEmpty()) add(input.text)
            if (!input.bigText.isNullOrEmpty()) add(input.bigText)
            if (!textLinesJoined.isNullOrEmpty()) add(textLinesJoined)
        }.joinToString("\n")

        val canonicalForRepeat = listOf(
            input.title.orEmpty(),
            input.bigText.orEmpty(),
            input.text.orEmpty(),
            textLinesJoined.orEmpty(),
        ).joinToString("\n").replace("\r\n", "\n")

        val sameTextWithin2m = checkAndRememberRecentText(
            pkg = input.pkg,
            canonicalText = canonicalForRepeat,
            nowElapsedMs = input.elapsedRealtimeMs,
        )

        val hiddenCheck = hiddenDetector.evaluate(
            title = input.title,
            text = input.text,
            bigText = input.bigText,
            textLines = input.textLines,
        )

        val matchesOtp = OtpDetector.isOneTimeCode(allTextForAnalysis)
        val hasAmount = AmountPatternDetector.hasAmountPattern(allTextForAnalysis)

        return ProbeEvent(
            type = ProbeEventType.NOTIFICATION,
            recordedAtMs = input.receivedTimeMs,
            pkg = input.pkg,
            postTimeMs = input.postTimeMs,
            fromShade = input.fromShade,
            hasTitle = input.hasTitle,
            titleLen = input.title?.length ?: 0,
            hasText = input.hasText,
            textLen = input.text?.length ?: 0,
            hasBigText = input.hasBigText,
            bigTextLen = input.bigText?.length ?: 0,
            hasTextLines = input.hasTextLines,
            textLinesCount = if (input.hasTextLines) input.textLines.size else 0,
            textLinesLen = textLinesLen,
            templateClass = sanitizeTemplateClass(input.templateClass),
            isGroupSummary = input.isGroupSummary,
            isOngoing = input.isOngoing,
            category = sanitizeCategory(input.category),
            sameKeyBefore = sameKeyBefore,
            sameTextWithin2m = sameTextWithin2m,
            looksHidden = hiddenCheck.looksHidden,
            hiddenLen = hiddenCheck.hiddenLen,
            sameHiddenTitle = hiddenCheck.sameTitleAsPrevHidden,
            sameHiddenText = hiddenCheck.sameTextAsPrevHidden,
            matchesOtp = matchesOtp,
            hasAmountPattern = hasAmount,
        )
    }

    private fun checkAndRememberRecentText(
        pkg: String,
        canonicalText: String,
        nowElapsedMs: Long,
    ): Boolean {
        val cutoff = nowElapsedMs - TWO_MINUTES_MS
        val iter = recentTextHashes.entries.iterator()
        while (iter.hasNext()) {
            val entry = iter.next()
            if (entry.value < cutoff) {
                iter.remove()
            }
        }
        val hash = SaltedHasher.sha256Hex(inMemorySaltHex, "$pkg\n$canonicalText")
        val prev = recentTextHashes[hash]
        val seenRecently = prev != null && (nowElapsedMs - prev) <= TWO_MINUTES_MS
        recentTextHashes[hash] = nowElapsedMs
        return seenRecently
    }

    companion object {
        const val TWO_MINUTES_MS = 120_000L

        private val TEMPLATE_SAFE_RE = Regex("^[A-Za-z0-9._$]{1,80}$")
        private val CATEGORY_SAFE_RE = Regex("^[A-Za-z0-9._-]{1,40}$")

        internal fun sanitizeTemplateClass(raw: String?): String {
            if (raw.isNullOrBlank()) return "none"
            return if (TEMPLATE_SAFE_RE.matches(raw)) raw else "custom"
        }

        internal fun sanitizeCategory(raw: String?): String {
            if (raw.isNullOrBlank()) return "none"
            return if (CATEGORY_SAFE_RE.matches(raw)) raw else "other"
        }
    }
}
