package com.example.companion

import com.example.companion.net.CHANNEL_TYPES
import com.example.companion.net.buildChannelUrl
import com.example.companion.net.isAllowedChannelType
import com.example.companion.net.parseChannelSession
import org.junit.Test

class ChannelParseTest {
    @Test
    fun parsesSessionMessage() {
        check(
            parseChannelSession("""{"type":"session","id":"x1","mode":"screen"}""")
                == ("x1" to "screen")
        )
    }

    @Test
    fun junkParsesToNull() {
        check(parseChannelSession("not json") == null)
        check(parseChannelSession("""{"type":"notify","title":"x"}""") == null)
        check(parseChannelSession("""{"type":"session"}""") == null)
        check(parseChannelSession("""{"type":"session","id":"","mode":"mic"}""") == null)
    }

    @Test
    fun channelTypesMatchServerAllowlist() {
        check(
            CHANNEL_TYPES == setOf(
                "screenshot", "notify", "click", "longpress", "scroll",
                "swipe", "type", "global", "session", "text",
                "clipboard", "location", "files", "sms", "contacts", "calllog",
                "record", "recordDone", "history", "fileGet", "fileReady",
            )
        )
    }

    @Test
    fun allowsOnlyKnownChannelTypes() {
        check(isAllowedChannelType("notify"))
        check(isAllowedChannelType("swipe"))
        check(!isAllowedChannelType("chat"))
    }

    @Test
    fun buildsChannelUrl() {
        check(
            buildChannelUrl("http://192.168.1.5:8000") ==
                "http://192.168.1.5:8000/api/v1/devices/me/channelsignal"
        )
        check(buildChannelUrl("http://192.168.1.5:8000/").startsWith("http://192.168.1.5:8000/api/v1"))
    }
}
