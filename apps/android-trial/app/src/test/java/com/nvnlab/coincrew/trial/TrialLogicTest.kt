package com.nvnlab.coincrew.trial

import org.junit.Assert.assertEquals
import org.junit.Assert.assertFalse
import org.junit.Assert.assertTrue
import org.junit.Test

class TrialLogicTest {

    @Test
    fun registryAllowsOnlyExpectedFourPackages() {
        assertTrue(TrialAppRegistry.isAllowedPackage("com.android.shell"))
        assertTrue(TrialAppRegistry.isAllowedPackage("com.VCB"))
        assertTrue(TrialAppRegistry.isAllowedPackage("com.google.android.apps.walletnfcrel"))
        assertTrue(TrialAppRegistry.isAllowedPackage("mobile.acb.com.vn"))

        assertFalse(TrialAppRegistry.isAllowedPackage("com.example.other"))
        assertFalse(TrialAppRegistry.isAllowedPackage("com.whatsapp"))
        assertFalse(TrialAppRegistry.isAllowedPackage(""))
        assertFalse(TrialAppRegistry.isAllowedPackage(null))
    }

    @Test
    fun realReadFactsExtractorExtractsOnlyBooleans() {
        val json = """{"otp":false,"amount":150000,"currency":"VND","direction":"out","merchant":"PHO HOA","accountLast4":"3456","date":"2026-10-27","notPayment":false}"""
        val facts = RealReadFactsExtractor.fromJson(json, hasBigText = true)
        assertTrue(facts.amount)
        assertTrue(facts.direction)
        assertTrue(facts.ending)
        assertTrue(facts.date)
        assertTrue(facts.shop)
        assertFalse(facts.notPayment)
        assertFalse(facts.otp)
        assertTrue(facts.bigText)
    }

    @Test
    fun realReadFactsExtractorHandlesNullAndOtp() {
        val json = """{"otp":true,"amount":null,"currency":null,"direction":null,"merchant":null,"accountLast4":null,"date":null,"notPayment":true}"""
        val facts = RealReadFactsExtractor.fromJson(json, hasBigText = false)
        assertFalse(facts.amount)
        assertFalse(facts.direction)
        assertFalse(facts.ending)
        assertFalse(facts.date)
        assertFalse(facts.shop)
        assertTrue(facts.notPayment)
        assertTrue(facts.otp)
        assertFalse(facts.bigText)
    }

    @Test
    fun jsonEqualityComparesStructurallyRegardlessOfKeyOrder() {
        val a = """{"otp":false,"amount":65000,"currency":"VND","direction":"out","merchant":null}"""
        val b = """{"merchant":null,"direction":"out","currency":"VND","amount":65000,"otp":false}"""
        val c = """{"otp":false,"amount":65001,"currency":"VND","direction":"out","merchant":null}"""
        assertTrue(JsonEquality.equals(a, b))
        assertFalse(JsonEquality.equals(a, c))
        assertFalse(JsonEquality.equals("not json", b))
    }

    @Test
    fun reportFormatterIncludesFactsAndExcludesModel() {
        val meta = TrialReportMetadata(
            generatedAtMs = 1_767_326_400_000L,
            androidVersion = "15",
            androidSdk = 35,
            appVersionName = "1.0.0",
            appVersionCode = 1L,
            appId = "com.nvnlab.coincrew.trial",
            timeZoneId = "Asia/Ho_Chi_Minh",
            jsSandboxSupported = true,
            notificationAccessEnabled = true,
            listenerConnected = true,
            totalStoredEvents = 1,
        )
        val ev = TrialEvent(
            id = 1L,
            type = TrialEventType.READ,
            recordedAtMs = 1_767_326_400_000L,
            pkg = "com.android.shell",
            appState = AppStateSnapshot(
                sinceActivitySec = 120L,
                sinceProcSec = 45L,
                sinceBootSec = 300L,
                screenOn = false,
                deviceIdle = true,
            ),
            caseIndex = 1,
            caseEqual = true,
            caseMs = 42L,
            realMs = 38L,
            retried = false,
            errorClass = null,
            realFacts = RealReadFacts(
                amount = true,
                direction = true,
                ending = true,
                date = true,
                shop = true,
                notPayment = false,
                otp = false,
                bigText = false,
            ),
        )
        val report = TrialReportFormatter.format(
            meta = meta,
            counts = listOf(AppReadCount("com.android.shell", 1)),
            events = listOf(ev),
        )
        assertTrue(report.contains("JavaScriptSandbox.isSupported: YES"))
        assertTrue(report.contains("READ pkg=com.android.shell case=1 equal=1 ms=42 realMs=38 retry=0 err=none"))
        assertTrue(report.contains("state(act=120s,proc=45s,boot=300s,scr=off,idle=1)"))
        assertTrue(report.contains("real(amt=1,dir=1,end=1,date=1,shop=1,notPay=0,otp=0,big=0)"))
        assertFalse(report.contains("Device:"))
    }

    @Test
    fun caseLoaderParsesCasesJson() {
        val sample = """[{"index":1,"id":"c1","input":{"source":"com.VCB","title":"T","text":"B"},"expectedJson":"{\"otp\":false}"}]"""
        val parsed = TrialCaseLoader.parseCasesJson(sample)
        assertEquals(1, parsed.size)
        assertEquals(1, parsed[0].index)
        assertEquals("c1", parsed[0].id)
        assertEquals("""{"otp":false}""", parsed[0].expectedJson)
    }
}
