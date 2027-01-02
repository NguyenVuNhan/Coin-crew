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

    fun displayNameFor(pkg: String): String = allowedPackages[pkg] ?: pkg
}
