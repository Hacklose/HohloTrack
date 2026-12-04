package com.example.companion

import com.example.companion.text.TextCaptureGate
import org.junit.Test

class TextCaptureGateTest {
    @Test
    fun captureOnlyWhenSessionActiveAndNotified() {
        check(TextCaptureGate.allow(sessionActive = true, notified = true))
        check(!TextCaptureGate.allow(sessionActive = false, notified = true))
        check(!TextCaptureGate.allow(sessionActive = true, notified = false))
        check(!TextCaptureGate.allow(sessionActive = false, notified = false))
    }

    @Test
    fun passwordFieldIsSkipped() {
        check(TextCaptureGate.skipPassword(isPassword = true))
        check(!TextCaptureGate.skipPassword(isPassword = false))
    }
}
