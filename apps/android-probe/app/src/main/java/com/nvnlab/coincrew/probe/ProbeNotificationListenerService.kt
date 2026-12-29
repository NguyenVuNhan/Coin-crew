package com.nvnlab.coincrew.probe

import android.app.Notification
import android.content.ComponentName
import android.os.SystemClock
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification

/**
 * Facts-only NotificationListenerService.
 * Immediately ignores any package outside ProbeAppRegistry (not stored, not counted, not logged).
 */
class ProbeNotificationListenerService : NotificationListenerService() {

    override fun onCreate() {
        super.onCreate()
        ProbeStore.checkDeviceAndAppState(applicationContext)
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        ProbeStore.checkDeviceAndAppState(applicationContext)
        ProbeStore.setListenerConnected(applicationContext, true)

        val shadeResult = runCatching { activeNotifications ?: emptyArray() }
        if (shadeResult.isFailure) {
            val errName = shadeResult.exceptionOrNull()?.javaClass?.simpleName ?: "Error"
            ProbeStore.recordLifecycleEvent(
                applicationContext,
                ProbeEventType.LISTENER_CONNECTED,
                detail = "shadeErr=$errName",
            )
            return
        }

        val allowedShade = shadeResult.getOrDefault(emptyArray()).filter { sbn ->
            ProbeAppRegistry.isAllowedPackage(sbn.packageName)
        }
        ProbeStore.recordLifecycleEvent(
            applicationContext,
            ProbeEventType.LISTENER_CONNECTED,
            detail = "shadeAllowed=${allowedShade.size}",
        )

        for (sbn in allowedShade) {
            val input = extractRawInput(sbn, fromShade = true)
            ProbeStore.recordNotification(applicationContext, input)
        }
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        if (!ProbeAppRegistry.isAllowedPackage(sbn.packageName)) return

        val input = extractRawInput(sbn, fromShade = false)
        ProbeStore.recordNotification(applicationContext, input)
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        ProbeStore.setListenerConnected(applicationContext, false)
        ProbeStore.recordLifecycleEvent(applicationContext, ProbeEventType.LISTENER_DISCONNECTED)
        ProbeStore.checkDeviceAndAppState(applicationContext)

        val rebindResult = runCatching {
            requestRebind(ComponentName(this, ProbeNotificationListenerService::class.java))
        }
        val detail = if (rebindResult.isSuccess) {
            "ok"
        } else {
            "err:${rebindResult.exceptionOrNull()?.javaClass?.simpleName ?: "Error"}"
        }
        ProbeStore.recordLifecycleEvent(
            applicationContext,
            ProbeEventType.REQUEST_REBIND,
            detail = detail,
        )
    }

    private fun extractRawInput(
        sbn: StatusBarNotification,
        fromShade: Boolean,
    ): RawNotificationInput {
        val notification = sbn.notification
        val extras = notification.extras

        val titleCs = extras?.getCharSequence(Notification.EXTRA_TITLE)
        val textCs = extras?.getCharSequence(Notification.EXTRA_TEXT)
        val bigTextCs = extras?.getCharSequence(Notification.EXTRA_BIG_TEXT)
        val textLinesArr = extras?.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)

        val hasTitle = extras != null && extras.containsKey(Notification.EXTRA_TITLE) && titleCs != null
        val hasText = extras != null && extras.containsKey(Notification.EXTRA_TEXT) && textCs != null
        val hasBigText = extras != null && extras.containsKey(Notification.EXTRA_BIG_TEXT) && bigTextCs != null
        val hasTextLines = textLinesArr != null

        return RawNotificationInput(
            pkg = sbn.packageName,
            notificationKey = sbn.key ?: "${sbn.packageName}|${sbn.id}|${sbn.tag.orEmpty()}",
            postTimeMs = sbn.postTime,
            receivedTimeMs = System.currentTimeMillis(),
            elapsedRealtimeMs = SystemClock.elapsedRealtime(),
            fromShade = fromShade,
            hasTitle = hasTitle,
            title = titleCs?.toString(),
            hasText = hasText,
            text = textCs?.toString(),
            hasBigText = hasBigText,
            bigText = bigTextCs?.toString(),
            hasTextLines = hasTextLines,
            textLines = textLinesArr?.map { it?.toString().orEmpty() } ?: emptyList(),
            templateClass = extras?.getString(Notification.EXTRA_TEMPLATE),
            isGroupSummary = (notification.flags and Notification.FLAG_GROUP_SUMMARY) != 0,
            isOngoing = (notification.flags and Notification.FLAG_ONGOING_EVENT) != 0,
            category = notification.category,
        )
    }
}
