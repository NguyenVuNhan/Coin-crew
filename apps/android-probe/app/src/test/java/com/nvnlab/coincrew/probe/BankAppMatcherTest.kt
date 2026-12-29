package com.nvnlab.coincrew.probe

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class BankAppMatcherTest {

    @Test
    fun matchesAllRequiredBankAndWalletKeywords() {
        val matchingLabels = listOf(
            "TPBank Mobile",
            "TPB QuickPay",
            "VPBank NEO",
            "Vietcombank",
            "VCB Digibank",
            "ACB ONE",
            "MoMo",
            "ZaloPay",
            "Techcombank Mobile",
            "MB Bank",
            "BIDV SmartBanking",
            "VietinBank iPay",
        )
        for (label in matchingLabels) {
            assertTrue("Expected match for $label", BankAppMatcher.matchesLabel(label))
        }

        val nonMatching = listOf("Zalo", "Facebook", "Chrome", "Settings", "CoinCrew Thử", "")
        for (label in nonMatching) {
            assertFalse("Expected no match for $label", BankAppMatcher.matchesLabel(label))
        }
    }

    @Test
    fun deduplicatesAndSortsMatchedLauncherApps() {
        val filtered = BankAppMatcher.filterAndSort(
            listOf(
                InstalledLauncherApp("Zalo", "com.zing.zalo"),
                InstalledLauncherApp("VCB Digibank", "com.VCB"),
                InstalledLauncherApp("VCB Digibank", "com.VCB"),
                InstalledLauncherApp("ACB ONE", "mobile.acb.com.vn"),
                InstalledLauncherApp("TPBank", "com.tpb.mb.gprsandroid"),
            ),
        )
        assertEquals(
            listOf(
                InstalledLauncherApp("ACB ONE", "mobile.acb.com.vn"),
                InstalledLauncherApp("TPBank", "com.tpb.mb.gprsandroid"),
                InstalledLauncherApp("VCB Digibank", "com.VCB"),
            ),
            filtered,
        )
    }
}
