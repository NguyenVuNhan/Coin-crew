package com.nvnlab.coincrew.probe

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test
import java.io.File

class CaptureAppListSyncTest {

    private fun locateRepoFile(relativePath: String): File {
        var dir: File? = File(System.getProperty("user.dir") ?: ".").absoluteFile
        while (dir != null) {
            val candidate = File(dir, relativePath)
            if (candidate.isFile) return candidate
            dir = dir.parentFile
        }
        error("Could not locate $relativePath walking up from ${System.getProperty("user.dir")}")
    }

    @Test
    fun probeRegistryMatchesAndroidCaptureAppsExactly() {
        val tsFile = locateRepoFile("libs/shared/capture/src/capture/apps.ts")
        val content = tsFile.readText(Charsets.UTF_8)

        val entryRegex = Regex(
            """\{\s*pkg:\s*'([^']+)',\s*name:\s*'([^']+)',\s*kind:\s*'([^']+)'\s*\}""",
        )
        val parsed = entryRegex.findAll(content).map { match ->
            CaptureApp(
                pkg = match.groupValues[1],
                name = match.groupValues[2],
                kind = match.groupValues[3],
            )
        }.toList()

        assertTrue("Expected at least 20 apps in apps.ts, got ${parsed.size}", parsed.size >= 20)
        assertEquals(
            "ProbeAppRegistry.APPS must stay in sync with ANDROID_CAPTURE_APPS in apps.ts",
            parsed,
            ProbeAppRegistry.APPS,
        )
    }

    @Test
    fun shellPackageIsNeverInReleaseAllowList() {
        assertFalse(ProbeAppRegistry.SHELL_PACKAGE in ProbeAppRegistry.PACKAGES)
        assertFalse(
            ProbeAppRegistry.isAllowedPackage(
                ProbeAppRegistry.SHELL_PACKAGE,
                allowShellPackage = false,
            ),
        )
        assertTrue(
            ProbeAppRegistry.isAllowedPackage(
                ProbeAppRegistry.SHELL_PACKAGE,
                allowShellPackage = true,
            ),
        )
    }

    @Test
    fun unlistedPackagesAreIgnoredInAllModes() {
        val disallowed = listOf(
            "com.zing.zalo",
            "com.whatsapp",
            "com.android.mms",
            "com.google.android.gm",
            "com.nvnlab.coincrew.probe",
            "",
            null,
        )
        for (pkg in disallowed) {
            assertFalse("release should ignore $pkg", ProbeAppRegistry.isAllowedPackage(pkg, allowShellPackage = false))
            assertFalse("debug should ignore $pkg", ProbeAppRegistry.isAllowedPackage(pkg, allowShellPackage = true))
        }
    }
}
