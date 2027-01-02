package com.nvnlab.coincrew.trial

object TrialAppRegistry {
    private val allowedPackages: Map<String, String> = linkedMapOf(
        "com.android.shell" to "Shell Test",
        "com.VCB" to "VCB Digibank",
        "com.google.android.apps.walletnfcrel" to "Google Wallet",
        "mobile.acb.com.vn" to "ACB ONE",
    )

    fun isAllowedPackage(pkg: String?): Boolean {
        if (pkg.isNullOrEmpty()) return false
        return allowedPackages.containsKey(pkg)
    }

    private val testTag = Regex("S[1-6]_[1-5]")

    /** The tag of one of our own test messages, or null. Any other tag is never kept. */
    fun testIdFor(pkg: String?, tag: String?): String? =
        tag?.takeIf { pkg == "com.android.shell" && testTag.matches(it) }

    fun displayNameFor(pkg: String): String = allowedPackages[pkg] ?: pkg
}
