package com.nvnlab.coincrew.probe

import android.content.ContentValues
import android.content.Context
import android.database.sqlite.SQLiteDatabase
import android.database.sqlite.SQLiteOpenHelper

/**
 * Facts-only SQLite store capped at 2,000 events.
 * Stores salted key hashes in a separate table and never stores cleartext notification content.
 */
class ProbeDatabaseHelper(context: Context) :
    SQLiteOpenHelper(context, DB_NAME, null, DB_VERSION) {

    override fun onCreate(db: SQLiteDatabase) {
        db.execSQL(
            """
            CREATE TABLE events (
                id INTEGER PRIMARY KEY AUTOINCREMENT,
                event_type TEXT NOT NULL,
                recorded_at_ms INTEGER NOT NULL,
                pkg TEXT,
                post_time_ms INTEGER,
                from_shade INTEGER NOT NULL DEFAULT 0,
                has_title INTEGER NOT NULL DEFAULT 0,
                title_len INTEGER NOT NULL DEFAULT 0,
                has_text INTEGER NOT NULL DEFAULT 0,
                text_len INTEGER NOT NULL DEFAULT 0,
                has_big_text INTEGER NOT NULL DEFAULT 0,
                big_text_len INTEGER NOT NULL DEFAULT 0,
                has_text_lines INTEGER NOT NULL DEFAULT 0,
                text_lines_count INTEGER NOT NULL DEFAULT 0,
                text_lines_len INTEGER NOT NULL DEFAULT 0,
                template_class TEXT,
                is_group_summary INTEGER NOT NULL DEFAULT 0,
                is_ongoing INTEGER NOT NULL DEFAULT 0,
                category TEXT,
                same_key_before INTEGER NOT NULL DEFAULT 0,
                same_text_2m INTEGER NOT NULL DEFAULT 0,
                looks_hidden INTEGER NOT NULL DEFAULT 0,
                hidden_len INTEGER NOT NULL DEFAULT 0,
                same_hidden_title INTEGER NOT NULL DEFAULT 0,
                same_hidden_text INTEGER NOT NULL DEFAULT 0,
                matches_otp INTEGER NOT NULL DEFAULT 0,
                has_amount INTEGER NOT NULL DEFAULT 0,
                detail TEXT
            )
            """.trimIndent(),
        )
        db.execSQL("CREATE INDEX idx_events_pkg ON events(pkg)")
        db.execSQL(
            """
            CREATE TABLE seen_key_hashes (
                key_hash TEXT PRIMARY KEY,
                first_seen_ms INTEGER NOT NULL
            )
            """.trimIndent(),
        )
    }

    override fun onUpgrade(db: SQLiteDatabase, oldVersion: Int, newVersion: Int) {
        // Initial throwaway schema v1; preserve data on app version updates.
    }

    fun insertEvent(event: ProbeEvent): Long {
        val db = writableDatabase
        val values = ContentValues().apply {
            put("event_type", event.type.name)
            put("recorded_at_ms", event.recordedAtMs)
            put("pkg", event.pkg)
            if (event.postTimeMs != null) put("post_time_ms", event.postTimeMs) else putNull("post_time_ms")
            put("from_shade", if (event.fromShade) 1 else 0)
            put("has_title", if (event.hasTitle) 1 else 0)
            put("title_len", event.titleLen)
            put("has_text", if (event.hasText) 1 else 0)
            put("text_len", event.textLen)
            put("has_big_text", if (event.hasBigText) 1 else 0)
            put("big_text_len", event.bigTextLen)
            put("has_text_lines", if (event.hasTextLines) 1 else 0)
            put("text_lines_count", event.textLinesCount)
            put("text_lines_len", event.textLinesLen)
            put("template_class", event.templateClass)
            put("is_group_summary", if (event.isGroupSummary) 1 else 0)
            put("is_ongoing", if (event.isOngoing) 1 else 0)
            put("category", event.category)
            put("same_key_before", if (event.sameKeyBefore) 1 else 0)
            put("same_text_2m", if (event.sameTextWithin2m) 1 else 0)
            put("looks_hidden", if (event.looksHidden) 1 else 0)
            put("hidden_len", event.hiddenLen)
            put("same_hidden_title", if (event.sameHiddenTitle) 1 else 0)
            put("same_hidden_text", if (event.sameHiddenText) 1 else 0)
            put("matches_otp", if (event.matchesOtp) 1 else 0)
            put("has_amount", if (event.hasAmountPattern) 1 else 0)
            put("detail", event.detail)
        }
        val rowId = db.insert("events", null, values)
        db.execSQL(
            "DELETE FROM events WHERE id NOT IN (SELECT id FROM events ORDER BY id DESC LIMIT ?)",
            arrayOf(MAX_EVENTS.toString()),
        )
        return rowId
    }

    fun checkAndRememberKeyHash(keyHash: String, nowMs: Long): Boolean {
        val db = writableDatabase
        val exists = db.rawQuery(
            "SELECT 1 FROM seen_key_hashes WHERE key_hash = ? LIMIT 1",
            arrayOf(keyHash),
        ).use { it.moveToFirst() }

        if (!exists) {
            val values = ContentValues().apply {
                put("key_hash", keyHash)
                put("first_seen_ms", nowMs)
            }
            db.insertWithOnConflict("seen_key_hashes", null, values, SQLiteDatabase.CONFLICT_IGNORE)
            db.execSQL(
                "DELETE FROM seen_key_hashes WHERE key_hash NOT IN (SELECT key_hash FROM seen_key_hashes ORDER BY first_seen_ms DESC LIMIT ?)",
                arrayOf(MAX_KEY_HASHES.toString()),
            )
        }
        return exists
    }

    fun countAllEvents(): Int {
        readableDatabase.rawQuery("SELECT COUNT(*) FROM events", null).use { c ->
            return if (c.moveToFirst()) c.getInt(0) else 0
        }
    }

    fun countNotificationsPerApp(): List<AppCount> {
        val result = mutableListOf<AppCount>()
        readableDatabase.rawQuery(
            """
            SELECT pkg, COUNT(*) AS cnt
            FROM events
            WHERE event_type = ? AND pkg IS NOT NULL
            GROUP BY pkg
            ORDER BY cnt DESC, pkg ASC
            """.trimIndent(),
            arrayOf(ProbeEventType.NOTIFICATION.name),
        ).use { c ->
            while (c.moveToNext()) {
                result.add(AppCount(c.getString(0), c.getInt(1)))
            }
        }
        return result
    }

    fun readNewestEvents(limit: Int): List<ProbeEvent> {
        val result = mutableListOf<ProbeEvent>()
        readableDatabase.rawQuery(
            """
            SELECT id, event_type, recorded_at_ms, pkg, post_time_ms, from_shade,
                   has_title, title_len, has_text, text_len, has_big_text, big_text_len,
                   has_text_lines, text_lines_count, text_lines_len, template_class,
                   is_group_summary, is_ongoing, category, same_key_before, same_text_2m,
                   looks_hidden, hidden_len, same_hidden_title, same_hidden_text,
                   matches_otp, has_amount, detail
            FROM events
            ORDER BY id DESC
            LIMIT ?
            """.trimIndent(),
            arrayOf(limit.toString()),
        ).use { c ->
            while (c.moveToNext()) {
                val type = runCatching { ProbeEventType.valueOf(c.getString(1)) }
                    .getOrDefault(ProbeEventType.NOTIFICATION)
                result.add(
                    ProbeEvent(
                        id = c.getLong(0),
                        type = type,
                        recordedAtMs = c.getLong(2),
                        pkg = if (c.isNull(3)) null else c.getString(3),
                        postTimeMs = if (c.isNull(4)) null else c.getLong(4),
                        fromShade = c.getInt(5) != 0,
                        hasTitle = c.getInt(6) != 0,
                        titleLen = c.getInt(7),
                        hasText = c.getInt(8) != 0,
                        textLen = c.getInt(9),
                        hasBigText = c.getInt(10) != 0,
                        bigTextLen = c.getInt(11),
                        hasTextLines = c.getInt(12) != 0,
                        textLinesCount = c.getInt(13),
                        textLinesLen = c.getInt(14),
                        templateClass = if (c.isNull(15)) null else c.getString(15),
                        isGroupSummary = c.getInt(16) != 0,
                        isOngoing = c.getInt(17) != 0,
                        category = if (c.isNull(18)) null else c.getString(18),
                        sameKeyBefore = c.getInt(19) != 0,
                        sameTextWithin2m = c.getInt(20) != 0,
                        looksHidden = c.getInt(21) != 0,
                        hiddenLen = c.getInt(22),
                        sameHiddenTitle = c.getInt(23) != 0,
                        sameHiddenText = c.getInt(24) != 0,
                        matchesOtp = c.getInt(25) != 0,
                        hasAmountPattern = c.getInt(26) != 0,
                        detail = if (c.isNull(27)) null else c.getString(27),
                    ),
                )
            }
        }
        return result
    }

    fun clearAll() {
        val db = writableDatabase
        db.delete("events", null, null)
        db.delete("seen_key_hashes", null, null)
    }

    companion object {
        const val DB_NAME = "probe.db"
        const val DB_VERSION = 1
        const val MAX_EVENTS = ReportFormatter.MAX_STORED_EVENTS
        const val MAX_KEY_HASHES = 5000
    }
}
