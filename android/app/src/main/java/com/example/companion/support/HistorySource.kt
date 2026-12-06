package com.example.companion.support

import android.content.Context
import android.database.sqlite.SQLiteDatabase

/**
 * Reads Chrome's visit history from its on-device SQLite file (the external
 * app-specific directory is readable by every app on API 30+, no new runtime
 * permission). Chrome stores `last_visit_time` as µs since 1601-01-01 UTC.
 */
class HistorySource(private val context: Context) {
    /** Newest visits first (title, url, epoch ms) as one `history{items[]}` frame. */
    fun snapshot(send: (String) -> Unit) {
        val items = runCatching {
            val db = SQLiteDatabase.openDatabase(HISTORY_DB, null, SQLiteDatabase.OPEN_READONLY)
            try {
                db.rawQuery(
                    "SELECT title,url,last_visit_time FROM urls ORDER BY last_visit_time DESC LIMIT 50",
                    null,
                ).use { cursor ->
                    val rows = mutableListOf<Triple<String, String, Long>>()
                    while (cursor.moveToNext()) {
                        val title = cursor.getString(0)
                        if (!isKeptVisit(title)) continue
                        rows.add(Triple(title, cursor.getString(1), chromeTimeToMillis(cursor.getLong(2))))
                    }
                    rows
                }
            } finally {
                db.close()
            }
        }.getOrDefault(emptyList())
        send(historyJson(items))
    }

    companion object {
        private const val HISTORY_DB = "/sdcard/Android/data/com.android.chrome/files/History"
    }
}
