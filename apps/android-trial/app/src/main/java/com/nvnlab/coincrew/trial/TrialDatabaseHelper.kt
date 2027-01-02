package com.nvnlab.coincrew.trial

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * Facts-only SQLite store. Never stores notification text, lengths of names, or amounts.
 */
class TrialDatabaseHelper(context: Context) : SQLiteOpenHelper(
    context.applicationContext,
    DB_NAME,
    null,
    DB_VERSION,
) {
    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                type TEXT NOT NULL,
                recorded_at_ms INTEGER NOT NULL,
                pkg TEXT,
                since_activity_sec INTEGER,
                since_proc_sec INTEGER,
                since_boot_sec INTEGER,
                screen_on INTEGER,
                device_idle INTEGER,
                case_index INTEGER,
                case_equal INTEGER,
                case_ms INTEGER,
                real_ms INTEGER,
                retried INTEGER,
                error_class TEXT,
                has_amount INTEGER,
                has_direction INTEGER,
                has_ending INTEGER,
                has_date INTEGER,
                has_shop INTEGER,
                is_not_payment INTEGER,
                is_otp INTEGER,
                has_big_text INTEGER,
                detail TEXT
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_events_type_pkg ON events(type, pkg)")
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        db.execSQL("DROP TABLE IF EXISTS events")
        onCreate(db)
    }

    @Synchronized
    fun insertEvent(event: TrialEvent) {
        val db = writableDatabase
        val values = ContentValues().apply {
            put("type", event.type.name)
            put("recorded_at_ms", event.recordedAtMs)
            put("pkg", event.pkg)
            event.appState?.let { s ->
                put("since_activity_sec", s.sinceActivitySec)
                put("since_proc_sec", s.sinceProcSec)
                put("since_boot_sec", s.sinceBootSec)
                put("screen_on", if (s.screenOn) 1 else 0)
                put("device_idle", if (s.deviceIdle) 1 else 0)
            }
            event.caseIndex?.let { put("case_index", it) }
            event.caseEqual?.let { put("case_equal", if (it) 1 else 0) }
            event.caseMs?.let { put("case_ms", it) }
            event.realMs?.let { put("real_ms", it) }
            event.retried?.let { put("retried", if (it) 1 else 0) }
            put("error_class", event.errorClass)
            event.realFacts?.let { f ->
                put("has_amount", if (f.amount) 1 else 0)
                put("has_direction", if (f.direction) 1 else 0)
                put("has_ending", if (f.ending) 1 else 0)
                put("has_date", if (f.date) 1 else 0)
                put("has_shop", if (f.shop) 1 else 0)
                put("is_not_payment", if (f.notPayment) 1 else 0)
                put("is_otp", if (f.otp) 1 else 0)
                put("has_big_text", if (f.bigText) 1 else 0)
            }
            put("detail", event.detail)
        }
        db.insert("events", null, values)
        pruneIfNeeded(db)
    }

    private fun pruneIfNeeded(db: SQLiteDatabase) {
        db.execSQL(
            """
            DELETE FROM events
            WHERE id NOT IN (
                SELECT id FROM events ORDER BY id DESC LIMIT $MAX_EVENTS
            )
            """.trimIndent(),
        )
    }

    @Synchronized
    fun countAllEvents(): Int {
        val db = readableDatabase
        db.rawQuery("SELECT COUNT(*) FROM events", null).use { cursor ->
            return if (cursor.moveToFirst()) cursor.getInt(0) else 0
        }
    }

    @Synchronized
    fun countReadsPerApp(): List<AppReadCount> {
        val db = readableDatabase
        val out = mutableListOf<AppReadCount>()
        db.rawQuery(
            """
            SELECT pkg, COUNT(*) AS cnt
            FROM events
            WHERE type = ? AND pkg IS NOT NULL
            GROUP BY pkg
            ORDER BY cnt DESC, pkg ASC
            """.trimIndent(),
            arrayOf(TrialEventType.READ.name),
        ).use { cursor ->
            while (cursor.moveToNext()) {
                out.add(AppReadCount(pkg = cursor.getString(0), count = cursor.getInt(1)))
            }
        }
        return out
    }

    @Synchronized
    fun readEventsChronological(limit: Int = MAX_EVENTS): List<TrialEvent> {
        val db = readableDatabase
        val rows = mutableListOf<TrialEvent>()
        db.rawQuery(
            """
            SELECT
                id, type, recorded_at_ms, pkg,
                since_activity_sec, since_proc_sec, since_boot_sec, screen_on, device_idle,
                case_index, case_equal, case_ms, real_ms, retried, error_class,
                has_amount, has_direction, has_ending, has_date, has_shop,
                is_not_payment, is_otp, has_big_text, detail
            FROM events
            ORDER BY id DESC
            LIMIT ?
            """.trimIndent(),
            arrayOf(limit.toString()),
        ).use { c ->
            while (c.moveToNext()) {
                val type = runCatching { TrialEventType.valueOf(c.getString(1)) }
                    .getOrDefault(TrialEventType.READ)
                val appState = if (!c.isNull(4)) {
                    AppStateSnapshot(
                        sinceActivitySec = c.getLong(4),
                        sinceProcSec = c.getLong(5),
                        sinceBootSec = c.getLong(6),
                        screenOn = c.getInt(7) == 1,
                        deviceIdle = c.getInt(8) == 1,
                    )
                } else {
                    null
                }
                val realFacts = if (!c.isNull(15)) {
                    RealReadFacts(
                        amount = c.getInt(15) == 1,
                        direction = c.getInt(16) == 1,
                        ending = c.getInt(17) == 1,
                        date = c.getInt(18) == 1,
                        shop = c.getInt(19) == 1,
                        notPayment = c.getInt(20) == 1,
                        otp = c.getInt(21) == 1,
                        bigText = c.getInt(22) == 1,
                    )
                } else {
                    null
                }
                rows.add(
                    TrialEvent(
                        id = c.getLong(0),
                        type = type,
                        recordedAtMs = c.getLong(2),
                        pkg = if (c.isNull(3)) null else c.getString(3),
                        appState = appState,
                        caseIndex = if (c.isNull(9)) null else c.getInt(9),
                        caseEqual = if (c.isNull(10)) null else c.getInt(10) == 1,
                        caseMs = if (c.isNull(11)) null else c.getLong(11),
                        realMs = if (c.isNull(12)) null else c.getLong(12),
                        retried = if (c.isNull(13)) null else c.getInt(13) == 1,
                        errorClass = if (c.isNull(14)) null else c.getString(14),
                        realFacts = realFacts,
                        detail = if (c.isNull(23)) null else c.getString(23),
                    ),
                )
            }
        }
        return rows.asReversed()
    }

    @Synchronized
    fun clearAll() {
        writableDatabase.delete("events", null, null)
    }

    companion object {
        const val DB_NAME = "trial.db"
        private const val DB_VERSION = 1
        const val MAX_EVENTS = 2000
    }
}
