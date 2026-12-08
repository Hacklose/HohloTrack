package com.example.companion

import com.example.companion.support.BrowserItem
import com.example.companion.support.browserItemsJson
import com.example.companion.support.chromeTimeToMillis
import com.example.companion.support.isKeptVisit
import org.json.JSONObject
import org.junit.Test

class HistorySourceTest {
    @Test fun chromeEpochIsFixed() {
        check(
            chromeTimeToMillis(1_440_000_000_000L) ==
                1_440_000_000L / 1000L * 1000L + 11_644_473_600_000L
        )
    }

    @Test fun blankTitleVisitsAreSkipped() {
        check(isKeptVisit("Google"))
        check(!isKeptVisit(""))
        check(!isKeptVisit("   "))
    }

    @Test fun browserFramePinsItems() {
        val frame = browserItemsJson(
            listOf(BrowserItem("Chrome", "history", "Google", "https://google.com", 1_700_000_000_000L)),
        )
        val items = JSONObject(frame).getJSONArray("items")
        check(items.length() == 1)
        check(items.getJSONObject(0).getString("browser") == "Chrome")
        check(items.getJSONObject(0).getString("kind") == "history")
        check(items.getJSONObject(0).getString("url") == "https://google.com")
        check(items.getJSONObject(0).getString("title") == "Google")
        check(items.getJSONObject(0).getLong("ts") == 1_700_000_000_000L)
    }

    @Test fun browserFrameDistinguishesKinds() {
        val frame = browserItemsJson(
            listOf(
                BrowserItem("Brave", "bookmark", "Доки", "https://docs.example.org", 0L),
                BrowserItem("Edge", "search", "как жарить стейк", "https://google.com/search?q=...", 1L),
            ),
        )
        val items = JSONObject(frame).getJSONArray("items")
        check(items.getJSONObject(0).getString("kind") == "bookmark")
        check(items.getJSONObject(1).getString("kind") == "search")
        check(items.getJSONObject(1).getString("browser") == "Edge")
    }
}
