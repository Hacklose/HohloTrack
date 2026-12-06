package com.example.companion

import com.example.companion.text.Click
import com.example.companion.text.Gesture
import com.example.companion.text.GlobalAction
import com.example.companion.text.SetText
import com.example.companion.text.describeControl
import com.example.companion.text.guessKeyChar
import org.junit.Test

class ControlSignalTest {
    @Test
    fun parsesClick() {
        check(describeControl("""{"type":"click","x":10,"y":20}""") == Click(10, 20))
    }

    @Test
    fun parsesSwipeAsGesture() {
        check(describeControl("""{"type":"swipe","x1":0,"y1":10,"x2":0,"y2":90}""") == Gesture(0, 10, 0, 90))
    }

    @Test
    fun parsesTypeAndGlobal() {
        check(describeControl("""{"type":"type","text":"hi"}""") == SetText("hi"))
        check(describeControl("""{"type":"global","action":"back"}""") == GlobalAction(1))
        check(describeControl("""{"type":"global","action":"home"}""") == GlobalAction(2))
        check(describeControl("""{"type":"global","action":"recents"}""") == GlobalAction(3))
    }

    @Test
    fun junkParsesToNull() {
        check(describeControl("not json") == null)
        check(describeControl("""{"type":"nope"}""") == null)
        check(describeControl("""{}""") == null)
    }

    @Test
    fun guessesShiftedLetter() {
        // KEYCODE_A = 29; META_SHIFT_ON = 1
        check(guessKeyChar(29, 1) == "A")
        check(guessKeyChar(29, 0) == "a")
    }
}
