package com.nvnlab.coincrew.probe

/**
 * Checks whether a notification text contains a money amount pattern (yes/no only).
 * Never extracts, returns, logs, or stores the matched value.
 */
object AmountPatternDetector {
    private const val WS = "[ \\t\\u00A0]"

    // Grouped thousands like 500.000, 500,000, 1.250.000, 50\u00A0000, -65,000, +41,884,869
    private val GROUPED_AMOUNT_RE = Regex(
        "(?<![0-9])[+-]?$WS*[0-9]{1,3}(?:[.,\\u00A0][0-9]{3})+(?![0-9])",
    )

    // Number directly followed by a currency marker: 500000 VND, +1 VND, 7.30 USD, 75.000đ, -75.000 ₫
    private val NUMBER_THEN_CURRENCY_RE = Regex(
        "(?<![0-9])[+-]?$WS*[0-9]+(?:[.,\\u00A0][0-9]{1,3})*$WS*(?:vnd|vnđ|usd|đ|₫)(?![A-Za-z0-9_])",
        RegexOption.IGNORE_CASE,
    )

    // Currency marker directly followed by a number: VND 45,000, +VND 2,000,000
    private val CURRENCY_THEN_NUMBER_RE = Regex(
        "(?<![A-Za-z0-9_])(?:vnd|vnđ|usd)$WS*[+-]?$WS*[0-9]+(?:[.,\\u00A0][0-9]{1,3})*(?![0-9])",
        RegexOption.IGNORE_CASE,
    )

    fun hasAmountPattern(text: String): Boolean {
        if (text.isEmpty()) return false
        return GROUPED_AMOUNT_RE.containsMatchIn(text) ||
            NUMBER_THEN_CURRENCY_RE.containsMatchIn(text) ||
            CURRENCY_THEN_NUMBER_RE.containsMatchIn(text)
    }
}
