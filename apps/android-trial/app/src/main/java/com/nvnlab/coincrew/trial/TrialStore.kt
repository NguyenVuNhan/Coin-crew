package com.nvnlab.coincrew.trial

import android.app.NotificationManager
import android.content.ComponentName
import android.content.Context
import android.content.pm.PackageManager
import android.content.res.Resources
import android.os.Build
import android.os.SystemClock
import android.provider.Settings
import org.json.JSONObject
import java.util.TimeZone
import java.util.concurrent.CopyOnWriteArraySet
import java.util.concurrent.Executors
import kotlin.math.abs

/**
 * Thread-safe singleton coordinating JavaScriptEngine reads, facts-only SQLite storage,
 * lifecycle detection, and report building.
 */
object TrialStore {
    private const val PREFS_NAME = "trial_meta"
    private const val KEY_NEXT_CASE_OFFSET = "next_case_offset"
    private const val KEY_LAST_BOOT_COUNT = "last_boot_count"
    private const val KEY_LAST_BOOT_TIME_MS = "last_boot_time_ms"
    private const val KEY_LAST_VERSION_CODE = "last_version_code"
    private const val KEY_LAST_ACCESS_GRANTED = "last_access_granted"
    private const val BOOT_TIME_DRIFT_TOLERANCE_MS = 60_000L

    private val worker = Executors.newSingleThreadExecutor { r ->
        Thread(r, "trial-reader-worker").apply { isDaemon = true }
    }

    @Volatile
    private var dbHelper: TrialDatabaseHelper? = null

    @Volatile
    private var readerInstance: TrialReader? = null

    @Volatile
    private var cachedCases: List<TrialCase>? = null

    private val listeners = CopyOnWriteArraySet<() -> Unit>()

    @Volatile
    var isListenerConnected: Boolean = false
        private set

    private fun db(context: Context): TrialDatabaseHelper {
        val existing = dbHelper
        if (existing != null) return existing
        synchronized(this) {
            return dbHelper ?: TrialDatabaseHelper(context.applicationContext).also { dbHelper = it }
        }
    }

    private fun reader(context: Context): TrialReader {
        val existing = readerInstance
        if (existing != null) return existing
        synchronized(this) {
            return readerInstance ?: TrialReaderFactory.create(context.applicationContext).also {
                readerInstance = it
            }
        }
    }

    private fun cases(context: Context): List<TrialCase> {
        val existing = cachedCases
        if (existing != null) return existing
        synchronized(this) {
            return cachedCases ?: TrialCaseLoader.loadFromAssets(context.applicationContext).also {
                cachedCases = it
            }
        }
    }

    private fun prefs(context: Context) =
        context.applicationContext.getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)

    fun isJsSandboxSupported(context: Context): Boolean = reader(context).isSupported()

    fun addChangeListener(listener: () -> Unit) {
        listeners.add(listener)
    }

    fun removeChangeListener(listener: () -> Unit) {
        listeners.remove(listener)
    }

    private fun notifyChanged() {
        for (listener in listeners) {
            runCatching { listener() }
        }
    }

    fun isNotificationAccessEnabled(context: Context): Boolean {
        val appCtx = context.applicationContext
        val component = ComponentName(appCtx, TrialNotificationListenerService::class.java)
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
        notifyChanged()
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
                TrialEvent(
                    type = TrialEventType.PHONE_RESTARTED,
                    recordedAtMs = nowMs,
                    detail = detail,
                ),
            )
            changed = true
        }

        val currentVersionCode = currentAppVersionCode(appCtx)
        val prevVersionCode = sp.getLong(KEY_LAST_VERSION_CODE, -1L)
        if (prevVersionCode > 0L && currentVersionCode != prevVersionCode) {
            db(appCtx).insertEvent(
                TrialEvent(
                    type = TrialEventType.APP_UPDATED,
                    recordedAtMs = nowMs,
                    detail = "v$prevVersionCode->v$currentVersionCode",
                ),
            )
            changed = true
        }

        val accessNow = isNotificationAccessEnabled(appCtx)
        val hasPrevAccess = sp.contains(KEY_LAST_ACCESS_GRANTED)
        val prevAccess = sp.getBoolean(KEY_LAST_ACCESS_GRANTED, false)
        if (!hasPrevAccess) {
            if (accessNow) {
                db(appCtx).insertEvent(
                    TrialEvent(type = TrialEventType.ACCESS_GRANTED, recordedAtMs = nowMs),
                )
                changed = true
            }
        } else if (accessNow != prevAccess) {
            db(appCtx).insertEvent(
                TrialEvent(
                    type = if (accessNow) TrialEventType.ACCESS_GRANTED else TrialEventType.ACCESS_REVOKED,
                    recordedAtMs = nowMs,
                ),
            )
            changed = true
        }

        sp.edit()
            .putInt(KEY_LAST_BOOT_COUNT, bootCount)
            .putLong(KEY_LAST_BOOT_TIME_MS, bootTimeMs)
            .putLong(KEY_LAST_VERSION_CODE, currentVersionCode)
            .putBoolean(KEY_LAST_ACCESS_GRANTED, accessNow)
            .apply()

        if (changed) notifyChanged()
    }

    fun recordLifecycleEvent(context: Context, type: TrialEventType, detail: String? = null) {
        val appCtx = context.applicationContext
        db(appCtx).insertEvent(
            TrialEvent(
                type = type,
                recordedAtMs = System.currentTimeMillis(),
                detail = detail,
            ),
        )
        notifyChanged()
    }

    fun handleNotificationAsync(
        context: Context,
        pkg: String,
        title: String?,
        body: String,
        hasBigText: Boolean,
        appState: AppStateSnapshot,
        testId: String?,
        postedAtMs: Long,
        onDone: () -> Unit,
    ) {
        val appCtx = context.applicationContext
        if (!TrialAppRegistry.isAllowedPackage(pkg)) return

        worker.execute {
            runCatching {
                processNotification(appCtx, pkg, title, body, hasBigText, appState, testId, postedAtMs)
            }.onFailure { err ->
                db(appCtx).insertEvent(
                    TrialEvent(
                        type = TrialEventType.READ,
                        recordedAtMs = System.currentTimeMillis(),
                        pkg = pkg,
                        appState = appState,
                        caseIndex = 0,
                        caseEqual = false,
                        caseMs = -1L,
                        realMs = -1L,
                        retried = false,
                        errorClass = err.javaClass.simpleName,
                        realFacts = RealReadFactsExtractor.fromJson(null, hasBigText),
                        detail = readDetail(testId, same = false, postedAtMs, body),
                    ),
                )
                notifyChanged()
            }
            onDone()
        }
    }

    private fun processNotification(
        appCtx: Context,
        pkg: String,
        title: String?,
        body: String,
        hasBigText: Boolean,
        appState: AppStateSnapshot,
        testId: String?,
        postedAtMs: Long,
    ) {
        val jsReader = reader(appCtx)
        val allCases = cases(appCtx)

        // 1. Read the real notification in memory and extract facts only
        val realInputJson = JSONObject().apply {
            put("source", pkg)
            if (title != null) put("title", title) else put("title", JSONObject.NULL)
            put("text", body)
        }.toString()

        val realOut = jsReader.read(realInputJson)
        val realFacts = when (realOut) {
            is ReadOutput.Success -> RealReadFactsExtractor.fromJson(realOut.json, hasBigText)
            is ReadOutput.Failure -> RealReadFactsExtractor.fromJson(null, hasBigText)
        }
        val realMs = when (realOut) {
            is ReadOutput.Success -> realOut.ms
            is ReadOutput.Failure -> realOut.ms
        }
        val realRetried = when (realOut) {
            is ReadOutput.Success -> realOut.retried
            is ReadOutput.Failure -> realOut.retried
        }
        val realErr = (realOut as? ReadOutput.Failure)?.errorClass

        // For our own test messages: does the text that arrived give Node's result?
        val expected = testId?.let { TrialCaseLoader.loadTestsFromAssets(appCtx)[it] }
        val same = expected != null && realOut is ReadOutput.Success &&
            JsonEquality.equals(realOut.json, expected)

        // 2. Run one case from cases.json and compare to Node's expected result
        val caseItem = nextCase(appCtx, allCases)
        val caseOut = jsReader.read(caseItem.inputJson)
        val (caseEqual, caseMs, caseRetried, caseErr) = when (caseOut) {
            is ReadOutput.Success -> Quad(
                JsonEquality.equals(caseOut.json, caseItem.expectedJson),
                caseOut.ms,
                caseOut.retried,
                null,
            )
            is ReadOutput.Failure -> Quad(false, caseOut.ms, caseOut.retried, caseOut.errorClass)
        }

        val combinedError = caseErr ?: realErr
        db(appCtx).insertEvent(
            TrialEvent(
                type = TrialEventType.READ,
                recordedAtMs = System.currentTimeMillis(),
                pkg = pkg,
                appState = appState,
                caseIndex = caseItem.index,
                caseEqual = caseEqual,
                caseMs = caseMs,
                realMs = realMs,
                retried = realRetried || caseRetried,
                errorClass = combinedError,
                realFacts = realFacts,
                detail = readDetail(testId, same, postedAtMs, body),
            ),
        )
        notifyChanged()
    }

    /** Android 15+ replaces text it takes for a one-time code with a fixed system sentence. */
    private fun isHiddenByAndroid(body: String): Boolean = runCatching {
        val res = Resources.getSystem()
        val id = res.getIdentifier("redacted_notification_message", "string", "android")
        id != 0 && body == res.getString(id)
    }.getOrDefault(false)

    private fun readDetail(testId: String?, same: Boolean, postedAtMs: Long, body: String): String {
        val since = (System.currentTimeMillis() - postedAtMs).coerceAtLeast(0L)
        val test = if (testId == null) "test=none" else "test=$testId same=${if (same) 1 else 0}"
        return "$test since=$since hidden=${if (isHiddenByAndroid(body)) 1 else 0}"
    }

    @Synchronized
    private fun nextCase(appCtx: Context, allCases: List<TrialCase>): TrialCase {
        val sp = prefs(appCtx)
        val offset = sp.getInt(KEY_NEXT_CASE_OFFSET, 0)
        val idx = ((offset % allCases.size) + allCases.size) % allCases.size
        sp.edit().putInt(KEY_NEXT_CASE_OFFSET, (idx + 1) % allCases.size).apply()
        return allCases[idx]
    }

    @Synchronized
    fun clearAllData(context: Context) {
        val appCtx = context.applicationContext
        db(appCtx).clearAll()
        prefs(appCtx).edit().putInt(KEY_NEXT_CASE_OFFSET, 0).apply()
        TrialApp.clearActivityVisibility(appCtx)
        notifyChanged()
    }

    fun getCountsPerApp(context: Context): List<AppReadCount> =
        db(context).countReadsPerApp()

    fun getTotalEventCount(context: Context): Int =
        db(context).countAllEvents()

    fun buildReport(context: Context): String {
        val appCtx = context.applicationContext
        val nowMs = System.currentTimeMillis()
        val tz = TimeZone.getDefault()

        val metadata = TrialReportMetadata(
            generatedAtMs = nowMs,
            androidVersion = Build.VERSION.RELEASE ?: "unknown",
            androidSdk = Build.VERSION.SDK_INT,
            appVersionName = currentAppVersionName(appCtx),
            appVersionCode = currentAppVersionCode(appCtx),
            appId = appCtx.packageName,
            timeZoneId = tz.id,
            jsSandboxSupported = isJsSandboxSupported(appCtx),
            notificationAccessEnabled = isNotificationAccessEnabled(appCtx),
            listenerConnected = isListenerConnected,
            totalStoredEvents = db(appCtx).countAllEvents(),
        )
        val counts = db(appCtx).countReadsPerApp()
        val events = db(appCtx).readEventsChronological()
        return TrialReportFormatter.format(metadata, counts, events)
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

    private data class Quad(
        val equal: Boolean,
        val ms: Long,
        val retried: Boolean,
        val errorClass: String?,
    )
}
