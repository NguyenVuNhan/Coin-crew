package com.nvnlab.coincrew.probe

data class HiddenCheckResult(
    val looksHidden: Boolean,
    val hiddenLen: Int,
    val sameTitleAsPrevHidden: Boolean,
    val sameTextAsPrevHidden: Boolean,
)

/**
 * Detects Android hidden sensitive notification placeholders in memory without storing any text.
 * Compares title/text against the previous hidden notification using salted in-memory hashes.
 */
class HiddenContentDetector(
    private val hashInMemory: (String) -> String,
) {
    private var lastHiddenTitleHash: String? = null
    private var lastHiddenTextHash: String? = null

    @Synchronized
    fun evaluate(
        title: String?,
        text: String?,
        bigText: String?,
        textLines: List<String>,
    ): HiddenCheckResult {
        val matchingField = findHiddenField(title, text, bigText, textLines)
        val looksHidden = matchingField != null
        val hiddenLen = matchingField?.length ?: 0

        val titleHash = title?.let { hashInMemory("title\n$it") }
        val textHash = text?.let { hashInMemory("text\n$it") }

        val sameTitle = titleHash != null && lastHiddenTitleHash != null && titleHash == lastHiddenTitleHash
        val sameText = textHash != null && lastHiddenTextHash != null && textHash == lastHiddenTextHash

        if (looksHidden) {
            if (titleHash != null) {
                lastHiddenTitleHash = titleHash
            }
            if (textHash != null) {
                lastHiddenTextHash = textHash
            }
        }

        return HiddenCheckResult(
            looksHidden = looksHidden,
            hiddenLen = hiddenLen,
            sameTitleAsPrevHidden = sameTitle,
            sameTextAsPrevHidden = sameText,
        )
    }

    @Synchronized
    fun clear() {
        lastHiddenTitleHash = null
        lastHiddenTextHash = null
    }

    companion object {
        private val KNOWN_PLACEHOLDERS: Set<String> = setOf(
            "sensitive notification content hidden",
            "sensitive content hidden",
            "contents hidden",
            "content hidden",
            "noi dung thong bao nhay cam bi an",
            "noi dung thong bao nhay cam da bi an",
            "da an noi dung thong bao nhay cam",
            "noi dung nhay cam bi an",
            "noi dung nhay cam da bi an",
            "da an noi dung nhay cam",
            "noi dung bi an",
            "noi dung da bi an",
            "da an noi dung",
            "thong bao nhay cam bi an",
            "thong bao nhay cam da bi an",
        )

        private val SUBSTRING_MARKERS: List<String> = listOf(
            "sensitive notification content hidden",
            "sensitive content hidden",
            "noi dung thong bao nhay cam",
        )

        internal fun matchesHiddenPlaceholder(value: String?): Boolean {
            if (value.isNullOrBlank()) return false
            val folded = OtpDetector.foldVi(value).trim()
            if (folded in KNOWN_PLACEHOLDERS) return true
            return SUBSTRING_MARKERS.any { marker -> folded.contains(marker) }
        }

        private fun findHiddenField(
            title: String?,
            text: String?,
            bigText: String?,
            textLines: List<String>,
        ): String? {
            if (matchesHiddenPlaceholder(text)) return text
            if (matchesHiddenPlaceholder(bigText)) return bigText
            textLines.firstOrNull { matchesHiddenPlaceholder(it) }?.let { return it }
            if (matchesHiddenPlaceholder(title)) return title
            return null
        }
    }
}
