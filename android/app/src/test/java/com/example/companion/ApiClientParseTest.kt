package com.example.companion

import com.example.companion.net.parseSessionId
import org.junit.Test

class ApiClientParseTest {
    @Test
    fun parsesSessionId() {
        check(parseSessionId("""{"id":"abc-123"}""") == "abc-123")
    }

    @Test
    fun missingIdReturnsNull() {
        check(parseSessionId("""{"mode":"screen"}""") == null)
    }

    @Test
    fun malformedReturnsNull() {
        check(parseSessionId("not json") == null)
    }
}
