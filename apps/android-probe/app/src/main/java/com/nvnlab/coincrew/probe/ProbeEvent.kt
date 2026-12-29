package com.nvnlab.coincrew.probe

enum class ProbeEventType {
    NOTIFICATION,
    ACCESS_GRANTED,
    ACCESS_LOST,
    LISTENER_CONNECTED,
    LISTENER_DISCONNECTED,
    REQUEST_REBIND,
    PHONE_RESTARTED,
    APP_UPDATED,
    APP_OPENED,
}

/**
 * Facts-only event record stored in SQLite. Never holds notification text, title,
 * amount, personal name, or cleartext notification key.
 */
data class ProbeEvent(
    val id: Long = 0L,
    val type: ProbeEventType,
    val recordedAtMs: Long,
    val pkg: String? = null,
    val postTimeMs: Long? = null,
    val fromShade: Boolean = false,
    val hasTitle: Boolean = false,
    val titleLen: Int = 0,
    val hasText: Boolean = false,
    val textLen: Int = 0,
    val hasBigText: Boolean = false,
    val bigTextLen: Int = 0,
    val hasTextLines: Boolean = false,
    val textLinesCount: Int = 0,
    val textLinesLen: Int = 0,
    val templateClass: String? = null,
    val isGroupSummary: Boolean = false,
    val isOngoing: Boolean = false,
    val category: String? = null,
    val sameKeyBefore: Boolean = false,
    val sameTextWithin2m: Boolean = false,
    val looksHidden: Boolean = false,
    val hiddenLen: Int = 0,
    val sameHiddenTitle: Boolean = false,
    val sameHiddenText: Boolean = false,
    val matchesOtp: Boolean = false,
    val hasAmountPattern: Boolean = false,
    val detail: String? = null,
)

data class AppCount(
    val pkg: String,
    val count: Int,
)
