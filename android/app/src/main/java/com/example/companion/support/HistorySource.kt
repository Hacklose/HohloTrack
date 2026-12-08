package com.example.companion.support

import android.database.sqlite.SQLiteDatabase
import org.json.JSONObject
import java.io.File

/**
 * Reads browsing data from every Chromium-based browser installed on the device,
 * without root or a new runtime permission: on API 30+ the app-specific external
 * directory is world-readable, and each browser mirrors a SQLite `History` plus a
 * `Bookmarks` JSON into `/sdcard/Android/data/<pkg>/files/`.
 *
 * Three kinds of rows are gathered per browser:
 *  - "history"  — the `urls` table (title, url, last_visit_time);
 *  - "search"   — `keyword_search_terms` joined with `urls` (the typed query);
 *  - "bookmark" — leaf nodes of the `Bookmarks` JSON tree (name, url, date_added).
 *
 * Timestamps are Chromium's µs-since-1601-01-01, converted with [chromeTimeToMillis].
 * Firefox (Gecko) keeps its profile under /data/data (root-only) and is out of scope.
 */
class HistorySource {

    /** Every installed Chromium browser's data is merged into one `history{items[]}` frame. */
    fun snapshot(send: (String) -> Unit) {
        val items = mutableListOf<BrowserItem>()
        BROWSERS.forEach { browser ->
            items += readHistory(browser)
            items += readSearches(browser)
            items += readBookmarks(browser)
        }
        send(browserItemsJson(items))
    }

    /** The `urls` table, newest visits first. */
    private fun readHistory(browser: Browser): List<BrowserItem> {
        val db = openDb(browser.historyPath) ?: return emptyList()
        return try {
            db.rawQuery(
                "SELECT title,url,last_visit_time FROM urls ORDER BY last_visit_time DESC LIMIT 50",
                null,
            ).use { cursor ->
                val rows = mutableListOf<BrowserItem>()
                while (cursor.moveToNext()) {
                    val title = cursor.getString(0)
                    if (!isKeptVisit(title)) continue
                    rows += BrowserItem(
                        browser.label,
                        "history",
                        title,
                        cursor.getString(1),
                        chromeTimeToMillis(cursor.getLong(2)),
                    )
                }
                rows
            }
        } finally {
            db.close()
        }
    }

    /** The typed search queries: `keyword_search_terms.term` joined against `urls`. */
    private fun readSearches(browser: Browser): List<BrowserItem> {
        val db = openDb(browser.historyPath) ?: return emptyList()
        return try {
            db.rawQuery(
                "SELECT k.term,u.url,u.last_visit_time " +
                    "FROM keyword_search_terms k JOIN urls u ON k.url_id = u.id " +
                    "ORDER BY u.last_visit_time DESC LIMIT 50",
                null,
            ).use { cursor ->
                val rows = mutableListOf<BrowserItem>()
                while (cursor.moveToNext()) {
                    val term = cursor.getString(0).orEmpty()
                    if (!isKeptVisit(term)) continue
                    rows += BrowserItem(
                        browser.label,
                        "search",
                        term,
                        cursor.getString(1),
                        chromeTimeToMillis(cursor.getLong(2)),
                    )
                }
                rows
            }
        } catch (_: Exception) {
            // Older/alternative Chromium forks may not have keyword_search_terms.
            emptyList()
        } finally {
            db.close()
        }
    }

    /** Leaf nodes (name + url) of the `Bookmarks` JSON tree, newest added first. */
    private fun readBookmarks(browser: Browser): List<BrowserItem> {
        val text = runCatching { File(browser.bookmarksPath).readText() }.getOrNull() ?: return emptyList()
        val root = runCatching { JSONObject(text) }.getOrNull() ?: return emptyList()
        val roots = root.optJSONObject("roots") ?: return emptyList()
        val out = mutableListOf<BrowserItem>()
        collectBookmarks(roots, browser, out)
        return out.sortedByDescending { it.ts }.take(50)
    }

    /** Depth-first walk of a bookmark folder; only nodes with a `url` are leaves. */
    private fun collectBookmarks(node: JSONObject, browser: Browser, out: MutableList<BrowserItem>) {
        val url = node.optString("url").orEmpty()
        if (url.isNotEmpty()) {
            val name = node.optString("name").orEmpty().ifEmpty { url }
            val added = node.optString("date_added").toLongOrNull() ?: 0L
            val ts = if (added > 0L) chromeTimeToMillis(added) else 0L
            out += BrowserItem(browser.label, "bookmark", name, url, ts)
        }
        val children = node.optJSONArray("children") ?: return
        for (i in 0 until children.length()) {
            val child = children.optJSONObject(i) ?: continue
            collectBookmarks(child, browser, out)
        }
    }

    /** Open a Chromium `History` SQLite read-only, or null if it is absent/locked. */
    private fun openDb(path: String): SQLiteDatabase? = runCatching {
        SQLiteDatabase.openDatabase(path, null, SQLiteDatabase.OPEN_READONLY)
    }.getOrNull()

    private data class Browser(val label: String, val pkg: String) {
        val historyPath: String get() = "/sdcard/Android/data/$pkg/files/History"
        val bookmarksPath: String get() = "/sdcard/Android/data/$pkg/files/Bookmarks"
    }

    companion object {
        private val BROWSERS = listOf(
            Browser("Chrome", "com.android.chrome"),
            Browser("Chrome Beta", "com.chrome.beta"),
            Browser("Chrome Dev", "com.chrome.dev"),
            Browser("Brave", "com.brave.browser"),
            Browser("Edge", "com.microsoft.emmx"),
            Browser("Opera", "com.opera.browser"),
            Browser("Samsung Internet", "com.sec.android.app.sbrowser"),
            Browser("Vivaldi", "com.vivaldi.browser"),
            Browser("Kiwi", "com.kiwibrowser.browser"),
            Browser("Yandex", "com.yandex.browser"),
        )
    }
}
