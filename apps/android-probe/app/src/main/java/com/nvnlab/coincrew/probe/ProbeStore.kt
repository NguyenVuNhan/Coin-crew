package com.nvnlab.coincrew.probe

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import java.io.File
import java.util.TimeZone
import java.util.concurrent.CopyOnWriteArraySet
import kotlin.math.abs

/**
 * Thread-safe singleton coordinating facts-only storage, lifecycle detection, and report building.
 */
object ProbeStore {
    private const val PREFS_NAME = "probe_meta"
    private const val KEY_SALT = "key_salt_hex"
    private const val KEY_LAST_BOOT_COUNT = "last_boot_count"
    private const val KEY_LAST_BOOT_TIME_MS = "last_boot_time_ms"
    private const val KEY_LAST_VERSION_CODE = "last_version_code"
    private const val KEY_LAST_ACCESS_GRANTED = "last_access_granted"
    private const val BOOT_TIME_DRIFT_TOLERANCE_MS = 60_000L

    @Volatile
    private var dbHelper: ProbeDatabaseHelper? = null

    private val extractor = NotificationFactExtractor()
    private val listeners = CopyOnWriteArraySet<() -> Unit>()

    @Volatile
    var isListenerConnected: Boolean = false
        private set

    private fun db(context: Context): ProbeDatabaseHelper {
        val existing = dbHelper
        if (existing != null) return existing
        synchronized(this) {
            return dbHelper ?: ProbeDatabaseHelper(context.applicationContext).also { dbHelper = it }
        }
    }

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun addChangeListener(listener: () -> Unit) {
        listeners.add(listener)
    }

    fun removeChangeListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    private fun notifyChanged(context: Context) {
        if (BuildConfig.DEBUG) {
            writeDebugReportSnapshot(context)
        }
        for (listener in listeners) {
            listener()
        }
    }

    @Synchronized
    private fun getOrCreateKeySalt(context: Context): String {
        val sp = prefs(context)
        val existing = sp.getString(KEY_SALT, null)
        if (!existing.isNullOrEmpty()) return existing
        val created = SaltedHasher.generateSaltHex()
        sp.edit().putString(KEY_SALT, created).apply()
        return created
    }

    fun isNotificationAccessEnabled(context: Context): Boolean {
        val appCtx = context.applicationContext
        val component = ComponentName(appCtx, ProbeNotificationListenerService::class.java)
        val nm = appCtx.getSystemService(NotificationManager::class.java)
        if (nm != null) {
            return nm.isNotificationListenerAccessGranted(component)
        }
        val flat = Settings.Secure.getString(appCtx.contentResolver, "enabled_notification_listeners")
            ?: return false
        return flat.split(':').any { entry ->
            ComponentName.unflattenFromString(entry) == component
        }
    }

    fun setListenerConnected(context: Context, connected: Boolean) {
        isListenerConnected = connected
        notifyChanged(context)
    }

    @Synchronized
    fun checkDeviceAndAppState(context: Context) {
        val appCtx = context.applicationContext
        val sp = prefs(appCtx)
        val nowMs = System.currentTimeMillis()
        val elapsedMs = SystemClock.elapsedRealtime()
        val bootTimeMs = nowMs - elapsedMs
        val bootCount = runCatching {
            Settings.Global.getInt(appCtx.contentResolver, Settings.Global.BOOT_COUNT, -1)
        }.getOrDefault(-1)

        var changed = false

        // 1. Phone restart check (no RECEIVE_BOOT_COMPLETED permission needed)
        val prevBootCount = sp.getInt(KEY_LAST_BOOT_COUNT, -1)
        val prevBootTimeMs = sp.getLong(KEY_LAST_BOOT_TIME_MS, 0L)
        val restarted = when {
            bootCount >= 0 && prevBootCount >= 0 -> bootCount != prevBootCount
            prevBootTimeMs > 0L -> abs(bootTimeMs - prevBootTimeMs) > BOOT_TIME_DRIFT_TOLERANCE_MS
            else -> false
        }
        if (restarted) {
            val detail = if (bootCount >= 0 && prevBootCount >= 0) {
                "bootCount=$prevBootCount->$bootCount"
            } else {
                "bootTimeChanged"
            }
            db(appCtx).insertEvent(
                ProbeEvent(
                    type = ProbeEventType.PHONE_RESTARTED,
                    recordedAtMs = nowMs,
                    detail = detail,
                ),
            )
            changed = true
        }

        // 2. App updated check
        val currentVersionCode = currentAppVersionCode(appCtx)
        val prevVersionCode = sp.getLong(KEY_LAST_VERSION_CODE, -1L)
        if (prevVersionCode > 0L && currentVersionCode != prevVersionCode) {
            db(appCtx).insertEvent(
                ProbeEvent(
                    type = ProbeEventType.APP_UPDATED,
                    recordedAtMs = nowMs,
                    detail = "v$prevVersionCode->v$currentVersionCode",
                ),
            )
            changed = true
        }

        // 3. Notification access granted / lost check
        val accessNow = isNotificationAccessEnabled(appCtx)
        val prevAccessState = sp.getInt(KEY_LAST_ACCESS_GRANTED, -1) // -1 unset, 0 off, 1 on
        if (prevAccessState == -1 && accessNow) {
            db(appCtx).insertEvent(
                ProbeEvent(
                    type = ProbeEventType.ACCESS_GRANTED,
                    recordedAtMs = nowMs,
                ),
            )
            changed = true
        } else if (prevAccessState == 0 && accessNow) {
            db(appCtx).insertEvent(
                ProbeEvent(
                    type = ProbeEventType.ACCESS_GRANTED,
                    recordedAtMs = nowMs,
                ),
            )
            changed = true
        } else if (prevAccessState == 1 && !accessNow) {
            db(appCtx).insertEvent(
                ProbeEvent(
                    type = ProbeEventType.ACCESS_LOST,
                    recordedAtMs = nowMs,
                ),
            )
            changed = true
        }

        sp.edit()
            .putInt(KEY_LAST_BOOT_COUNT, bootCount)
            .putLong(KEY_LAST_BOOT_TIME_MS, bootTimeMs)
            .putLong(KEY_LAST_VERSION_CODE, currentVersionCode)
            .putInt(KEY_LAST_ACCESS_GRANTED, if (accessNow) 1 else 0)
            .apply()

        if (changed) {
            notifyChanged(appCtx)
        }
    }

    @Synchronized
    fun recordLifecycleEvent(context: Context, type: ProbeEventType, detail: String? = null) {
        val appCtx = context.applicationContext
        db(appCtx).insertEvent(
            ProbeEvent(
                type = type,
                recordedAtMs = System.currentTimeMillis(),
                detail = detail,
            ),
        )
        notifyChanged(appCtx)
    }

    @Synchronized
    fun recordNotification(context: Context, input: RawNotificationInput) {
        val appCtx = context.applicationContext
        if (!ProbeAppRegistry.isAllowedPackage(input.pkg)) return

        val keySalt = getOrCreateKeySalt(appCtx)
        val event = extractor.extract(
            input = input,
            keySaltHex = keySalt,
            checkAndRememberKeyHash = { hash ->
                db(appCtx).checkAndRememberKeyHash(hash, input.receivedTimeMs)
            },
        )
        db(appCtx).insertEvent(event)
        notifyChanged(appCtx)
    }

    @Synchronized
    fun clearAllData(context: Context) {
        val appCtx = context.applicationContext
        db(appCtx).clearAll()
        extractor.clearInMemoryState()
        prefs(appCtx).edit()
            .putString(KEY_SALT, SaltedHasher.generateSaltHex())
            .apply()
        notifyChanged(appCtx)
    }

    fun getCountsPerApp(context: Context): List<AppCount> =
        db(context).countNotificationsPerApp()

    fun getTotalEventCount(context: Context): Int =
        db(context).countAllEvents()

    fun buildReport(context: Context): String {
        val appCtx = context.applicationContext
        val nowMs = System.currentTimeMillis()
        val tz = TimeZone.getDefault()
        val offsetMinutes = tz.getOffset(nowMs) / 60_000
        val deviceModel = buildString {
            val manufacturer = Build.MANUFACTURER?.trim().orEmpty()
            val model = Build.MODEL?.trim().orEmpty()
            if (manufacturer.isNotEmpty() && !model.startsWith(manufacturer, ignoreCase = true)) {
                append(manufacturer).append(' ')
            }
            append(model)
        }.ifBlank { "unknown" }

        val metadata = ReportMetadata(
            generatedAtMs = nowMs,
            deviceModel = deviceModel,
            androidVersion = Build.VERSION.RELEASE ?: "unknown",
            androidSdk = Build.VERSION.SDK_INT,
            appVersionName = currentAppVersionName(appCtx),
            appVersionCode = currentAppVersionCode(appCtx),
            appId = appCtx.packageName,
            timeZoneId = tz.id,
            timeZoneOffsetMinutes = offsetMinutes,
            notificationAccessEnabled = isNotificationAccessEnabled(appCtx),
            listenerConnected = isListenerConnected,
            totalStoredEvents = db(appCtx).countAllEvents(),
        )

        val counts = db(appCtx).countNotificationsPerApp()
        val matchedApps = queryMatchedLauncherApps(appCtx)
        val events = db(appCtx).readNewestEvents(ReportFormatter.MAX_REPORT_EVENTS)
        return ReportFormatter.format(metadata, counts, matchedApps, events)
    }

    fun queryMatchedLauncherApps(context: Context): List<InstalledLauncherApp> {
        val pm = context.packageManager
        val intent = Intent(Intent.ACTION_MAIN).addCategory(Intent.CATEGORY_LAUNCHER)
        val activities = if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.queryIntentActivities(intent, PackageManager.ResolveInfoFlags.of(0L))
        } else {
            @Suppress("DEPRECATION")
            pm.queryIntentActivities(intent, 0)
        }
        val candidates = activities.mapNotNull { info ->
            val pkg = info.activityInfo?.packageName ?: return@mapNotNull null
            val label = info.loadLabel(pm)?.toString().orEmpty()
            InstalledLauncherApp(label = label, pkg = pkg)
        }
        return BankAppMatcher.filterAndSort(candidates)
    }

    fun currentAppVersionCode(context: Context): Long {
        val info = getPackageInfoCompat(context)
        return info?.longVersionCode ?: BuildConfig.VERSION_CODE.toLong()
    }

    fun currentAppVersionName(context: Context): String {
        val info = getPackageInfoCompat(context)
        return info?.versionName ?: BuildConfig.VERSION_NAME
    }

    private fun getPackageInfoCompat(context: Context) = runCatching {
        val pm = context.packageManager
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            pm.getPackageInfo(context.packageName, PackageManager.PackageInfoFlags.of(0L))
        } else {
            @Suppress("DEPRECATION")
            pm.getPackageInfo(context.packageName, 0)
        }
    }.getOrNull()

    fun writeDebugReportSnapshot(context: Context) {
        if (!BuildConfig.DEBUG) return
        runCatching {
            val report = buildReport(context)
            File(context.applicationContext.filesDir, "debug_report.txt").writeText(report, Charsets.UTF_8)
        }
    }
}
