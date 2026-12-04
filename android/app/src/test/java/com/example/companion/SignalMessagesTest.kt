package com.example.companion

import com.example.companion.net.ALLOWED_SIGNAL_TYPES
import com.example.companion.net.buildSignalUrl
import com.example.companion.net.isAllowedSignalType
import org.junit.Test

class SignalMessagesTest {
    @Test
    fun allowedSetMatchesServerAllowlist() {
        check(ALLOWED_SIGNAL_TYPES == setOf("offer", "answer", "ice", "bye", "text"))
    }

    @Test
    fun buildsSignalUrl() {
        check(
            buildSignalUrl("http://192.168.1.5:8000", "s1", "tok") ==
                "http://192.168.1.5:8000/api/v1/support-sessions/s1/signal?token=tok"
        )
    }

    @Test
    fun allowsOnlyKnownTypes() {
        check(isAllowedSignalType("offer"))
        check(isAllowedSignalType("text"))
        check(!isAllowedSignalType("chat"))
    }
}
