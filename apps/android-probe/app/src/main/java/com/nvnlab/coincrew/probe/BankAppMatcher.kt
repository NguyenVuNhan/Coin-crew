package com.nvnlab.coincrew.probe

data class InstalledLauncherApp(
    val label: String,
    val pkg: String,
)

/**
 * Filters installed launcher apps to report only bank/wallet candidates (name + package only)
 * so unverified package names can be confirmed on real phones.
 */
object BankAppMatcher {
    val KEYWORDS: List<String> = listOf(
        "tpbank",
        "tpb",
        "vpbank",
        "vietcombank",
        "vcb",
        "acb",
        "momo",
        "zalopay",
        "techcombank",
        "mb bank",
        "bidv",
        "vietinbank",
    )

    fun matchesLabel(label: String): Boolean {
        if (label.isBlank()) return false
        val folded = OtpDetector.foldVi(label)
        return KEYWORDS.any { keyword -> folded.contains(keyword) }
    }

    fun filterAndSort(apps: Iterable<InstalledLauncherApp>): List<InstalledLauncherApp> {
        val uniqueByPkg = LinkedHashMap<String, InstalledLauncherApp>()
        for (app in apps) {
            if (app.pkg.isBlank()) continue
            if (!matchesLabel(app.label)) continue
            uniqueByPkg.putIfAbsent(app.pkg, InstalledLauncherApp(app.label.trim(), app.pkg))
        }
        return uniqueByPkg.values.sortedWith(
            compareBy<InstalledLauncherApp> { OtpDetector.foldVi(it.label) }
                .thenBy { it.pkg },
        )
    }
}
