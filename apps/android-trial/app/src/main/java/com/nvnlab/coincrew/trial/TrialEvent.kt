package com.nvnlab.coincrew.trial

enum class TrialEventType {
    READ,
    LISTENER_CONNECTED,
    LISTENER_DISCONNECTED,
    REQUEST_REBIND,
    APP_OPENED,
    APP_UPDATED,
    PHONE_RESTARTED,
    ACCESS_GRANTED,
    ACCESS_REVOKED,
}

data class AppStateSnapshot(
    val sinceActivitySec: Long,
    val sinceProcSec: Long,
    val sinceBootSec: Long,
    val screenOn: Boolean,
    val deviceIdle: Boolean,
)

data class RealReadFacts(
    val amount: Boolean,
    val direction: Boolean,
    val ending: Boolean,
    val date: Boolean,
    val shop: Boolean,
    val notPayment: Boolean,
    val otp: Boolean,
    val bigText: Boolean,
)

data class TrialEvent(
    val id: Long = 0L,
    val type: TrialEventType,
    val recordedAtMs: Long,
    val pkg: String? = null,
    val appState: AppStateSnapshot? = null,
    val caseIndex: Int? = null,
    val caseEqual: Boolean? = null,
    val caseMs: Long? = null,
    val realMs: Long? = null,
    val retried: Boolean? = null,
    val errorClass: String? = null,
    val realFacts: RealReadFacts? = null,
    val detail: String? = null,
)

data class AppReadCount(
    val pkg: String,
    val count: Int,
)
