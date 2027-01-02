package com.nvnlab.coincrew.trial

import android.app.Activity
import android.app.Application
import android.content.Context
import android.os.Bundle
import android.os.PowerManager
import android.os.SystemClock
import java.util.concurrent.atomic.AtomicInteger
import kotlin.math.max

class TrialApp : Application() {
    override fun onCreate() {
        super.onCreate()
        processStartElapsedMs = SystemClock.elapsedRealtime()
        registerActivityLifecycleCallbacks(
            object : ActivityLifecycleCallbacks {
                override fun onActivityCreated(activity: Activity, savedInstanceState: Bundle?) = Unit
                override fun onActivityStarted(activity: Activity) = Unit

                override fun onActivityResumed(activity: Activity) {
                    visibleActivityCount.incrementAndGet()
                    markActivityVisible(applicationContext)
                }

                override fun onActivityPaused(activity: Activity) {
                    visibleActivityCount.decrementAndGet().coerceAtLeast(0).let {
                        if (it == 0) visibleActivityCount.set(0)
                    }
                    markActivityVisible(applicationContext)
                }

                override fun onActivityStopped(activity: Activity) = Unit
                override fun onActivitySaveInstanceState(activity: Activity, outState: Bundle) = Unit
                override fun onActivityDestroyed(activity: Activity) = Unit
            },
        )
    }

    companion object {
        private const val PREFS_NAME = "trial_meta"
        private const val KEY_LAST_ACTIVITY_VISIBLE_WALL_MS = "last_activity_visible_wall_ms"

        @Volatile
        private var processStartElapsedMs: Long = SystemClock.elapsedRealtime()

        private val visibleActivityCount = AtomicInteger(0)

        fun markActivityVisible(context: Context) {
            val now = System.currentTimeMillis()
            context.applicationContext
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .putLong(KEY_LAST_ACTIVITY_VISIBLE_WALL_MS, now)
                .apply()
        }

        fun clearActivityVisibility(context: Context) {
            context.applicationContext
                .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                .edit()
                .remove(KEY_LAST_ACTIVITY_VISIBLE_WALL_MS)
                .apply()
        }

        fun captureStateSnapshot(context: Context): AppStateSnapshot {
            val appCtx = context.applicationContext
            val elapsedNow = SystemClock.elapsedRealtime()
            val sinceProcSec = max(0L, (elapsedNow - processStartElapsedMs) / 1000L)
            val sinceBootSec = max(0L, elapsedNow / 1000L)

            val sinceActivitySec = if (visibleActivityCount.get() > 0) {
                0L
            } else {
                val lastWall = appCtx
                    .getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
                    .getLong(KEY_LAST_ACTIVITY_VISIBLE_WALL_MS, -1L)
                if (lastWall <= 0L) {
                    -1L
                } else {
                    max(0L, (System.currentTimeMillis() - lastWall) / 1000L)
                }
            }

            val pm = appCtx.getSystemService(PowerManager::class.java)
            val screenOn = pm?.isInteractive ?: false
            val deviceIdle = pm?.isDeviceIdleMode ?: false

            return AppStateSnapshot(
                sinceActivitySec = sinceActivitySec,
                sinceProcSec = sinceProcSec,
                sinceBootSec = sinceBootSec,
                screenOn = screenOn,
                deviceIdle = deviceIdle,
            )
        }
    }
}
