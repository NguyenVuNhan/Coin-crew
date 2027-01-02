package com.nvnlab.coincrew.trial

import android.app.Notification
import android.content.ComponentName
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import java.io.FileDescriptor
import java.io.PrintWriter

/**
 * Facts-only NotificationListenerService for the JavaScriptEngine trial.
 * Supports read-only report export via `adb shell dumpsys activity service`.
 */
class TrialNotificationListenerService : NotificationListenerService() {

    override fun onCreate() {
        super.onCreate()
        TrialStore.checkDeviceAndAppState(applicationContext)
    }

    override fun onListenerConnected() {
        super.onListenerConnected()
        TrialStore.checkDeviceAndAppState(applicationContext)
        TrialStore.setListenerConnected(applicationContext, true)
        val supported = if (TrialStore.isJsSandboxSupported(applicationContext)) 1 else 0
        TrialStore.recordLifecycleEvent(
            applicationContext,
            TrialEventType.LISTENER_CONNECTED,
            detail = "jsSupported=$supported",
        )
    }

    override fun onNotificationPosted(sbn: StatusBarNotification?) {
        if (sbn == null) return
        val pkg = sbn.packageName
        if (!TrialAppRegistry.isAllowedPackage(pkg)) return

        val appState = TrialApp.captureStateSnapshot(applicationContext)
        val extras = sbn.notification?.extras
        val title = extras?.getCharSequence(Notification.EXTRA_TITLE)?.toString()
        val bigText = extras?.getCharSequence(Notification.EXTRA_BIG_TEXT)?.toString()
        val text = extras?.getCharSequence(Notification.EXTRA_TEXT)?.toString()
        val textLines = extras?.getCharSequenceArray(Notification.EXTRA_TEXT_LINES)
            ?.mapNotNull { it?.toString() }
            ?.filter { it.isNotEmpty() }
            ?.joinToString("\n")

        val hasBigText = !bigText.isNullOrEmpty()
        val body = when {
            !bigText.isNullOrEmpty() -> bigText
            !text.isNullOrEmpty() -> text
            !textLines.isNullOrEmpty() -> textLines
            else -> ""
        }

        // Android adds an empty summary once an app has several messages; it is not a message.
        val isSummary = ((sbn.notification?.flags ?: 0) and Notification.FLAG_GROUP_SUMMARY) != 0
        if (isSummary && (pkg == "com.android.shell" || (title.isNullOrBlank() && body.isBlank()))) return

        val testId = TrialAppRegistry.testIdFor(pkg, sbn.tag)
        val key = sbn.key

        TrialStore.handleNotificationAsync(
            context = applicationContext,
            pkg = pkg,
            title = title,
            body = body,
            hasBigText = hasBigText,
            appState = appState,
            testId = testId,
            postedAtMs = sbn.postTime,
            onDone = {
                // Dismiss only our own test messages, after the read is stored.
                if (testId != null) runCatching { cancelNotification(key) }
            },
        )
    }

    override fun onListenerDisconnected() {
        super.onListenerDisconnected()
        TrialStore.setListenerConnected(applicationContext, false)
        TrialStore.recordLifecycleEvent(applicationContext, TrialEventType.LISTENER_DISCONNECTED)
        TrialStore.checkDeviceAndAppState(applicationContext)

        val rebindResult = runCatching {
            requestRebind(ComponentName(this, TrialNotificationListenerService::class.java))
        }
        val detail = if (rebindResult.isSuccess) {
            "ok"
        } else {
            "err:${rebindResult.exceptionOrNull()?.javaClass?.simpleName ?: "Error"}"
        }
        TrialStore.recordLifecycleEvent(
            applicationContext,
            TrialEventType.REQUEST_REBIND,
            detail = detail,
        )
    }

    override fun dump(fd: FileDescriptor, writer: PrintWriter, args: Array<out String>?) {
        super.dump(fd, writer, args)
        writer.println("=== COINCREW_TRIAL_REPORT_START ===")
        writer.println(TrialStore.buildReport(applicationContext))
        writer.println("=== COINCREW_TRIAL_REPORT_END ===")
        writer.flush()
    }
}
