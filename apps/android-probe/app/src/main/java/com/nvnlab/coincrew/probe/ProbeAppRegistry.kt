package com.nvnlab.coincrew.probe

data class CaptureApp(
    val pkg: String,
    val name: String,
    val kind: String,
)

/**
 * Fixed copy of ANDROID_CAPTURE_APPS from libs/shared/capture/src/capture/apps.ts.
 * CaptureAppListSyncTest enforces exact parity with the TypeScript source of truth.
 */
object ProbeAppRegistry {
    const val SHELL_PACKAGE = "com.android.shell"

    val APPS: List<CaptureApp> = listOf(
        CaptureApp("com.VCB", "VCB Digibank", "bank"),
        CaptureApp("mobile.acb.com.vn", "ACB ONE", "bank"),
        CaptureApp("com.mservice.momotransfer", "MoMo", "wallet"),
        CaptureApp("vn.com.vng.zalopay", "ZaloPay", "wallet"),
        CaptureApp("com.grabtaxi.passenger", "Grab", "shop"),
        CaptureApp("com.gsm.customer", "Xanh SM", "shop"),
        CaptureApp("vn.com.techcombank.bb.app", "Techcombank", "bank"),
        CaptureApp("com.techcombank.mobile", "Techcombank", "bank"),
        CaptureApp("com.mbmobile", "MB Bank", "bank"),
        CaptureApp("com.mbbank", "MB Bank", "bank"),
        CaptureApp("com.vpbank.neo", "VPBank NEO", "bank"),
        CaptureApp("com.vnpay.vpbankonline", "VPBank NEO", "bank"),
        CaptureApp("com.vpb.mbanking", "VPBank NEO", "bank"),
        CaptureApp("com.tpb.mb.gprsandroid", "TPBank", "bank"),
        CaptureApp("com.vnpay.bidv", "BIDV", "bank"),
        CaptureApp("com.vietinbank.ipay", "VietinBank", "bank"),
        CaptureApp("com.vnpay.Agribank3g", "Agribank", "bank"),
        CaptureApp("com.sacombank.ewallet", "Sacombank", "bank"),
        CaptureApp("com.vib.myvib2", "VIB", "bank"),
        CaptureApp("com.vnpay.hdbank", "HDBank", "bank"),
        CaptureApp("vn.com.seabank.mb1", "SeABank", "bank"),
        CaptureApp("com.beeasy.toppay", "ShopeePay", "wallet"),
        CaptureApp("com.shopee.vn", "Shopee", "shop"),
        CaptureApp("com.samsung.android.spay", "Samsung Wallet", "wallet"),
        CaptureApp("com.google.android.apps.walletnfcrel", "Google Wallet", "wallet"),
    )

    val PACKAGES: Set<String> = APPS.map { it.pkg }.toSet()

    private val NAME_BY_PACKAGE: Map<String, String> = APPS.associate { it.pkg to it.name }

    fun isAllowedPackage(
        pkg: String?,
        allowShellPackage: Boolean = BuildConfig.ALLOW_SHELL_PACKAGE,
    ): Boolean {
        if (pkg.isNullOrEmpty()) return false
        if (pkg in PACKAGES) return true
        return allowShellPackage && pkg == SHELL_PACKAGE
    }

    fun displayNameFor(pkg: String): String {
        NAME_BY_PACKAGE[pkg]?.let { return it }
        if (pkg == SHELL_PACKAGE) return "Android Shell (emulator test)"
        return pkg
    }
}
