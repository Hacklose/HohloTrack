package com.example.companion.text

import org.json.JSONObject

/** A control command decoded from a channel/peer "type" message. */
sealed class ControlAction

data class Click(val x: Int, val y: Int) : ControlAction()
data class LongPress(val x: Int, val y: Int) : ControlAction()
data class Scroll(val x: Int, val y: Int, val dir: String) : ControlAction()
data class Gesture(val x1: Int, val y1: Int, val x2: Int, val y2: Int) : ControlAction()
data class SetText(val text: String) : ControlAction()
data class GlobalAction(val action: Int) : ControlAction()

/** Map the panel's global-button names onto AccessibilityService GLOBAL_ACTION codes. */
fun globalActionCode(action: String): Int = when (action) {
    "back" -> 1
    "home" -> 2
    "recents" -> 3
    else -> 1
}

/** Parse one control frame (channel allowlist types); null when the JSON is junk. */
fun describeControl(json: String): ControlAction? {
    val o = runCatching { JSONObject(json) }.getOrNull() ?: return null
    return when (o.optString("type")) {
        "click" -> Click(o.optInt("x"), o.optInt("y"))
        "longpress" -> LongPress(o.optInt("x"), o.optInt("y"))
        "scroll" -> Scroll(o.optInt("x"), o.optInt("y"), o.optString("dir"))
        "swipe" -> Gesture(o.optInt("x1"), o.optInt("y1"), o.optInt("x2"), o.optInt("y2"))
        "type" -> SetText(o.optString("text"))
        "global" -> GlobalAction(globalActionCode(o.optString("action")))
        else -> null
    }
}

/** Best-effort character for a key event: KEYCODE_A..Z are contiguous (29..54). */
fun guessKeyChar(keyCode: Int, meta: Int): String? {
    val shift = (meta and 1) != 0 // KeyEvent.META_SHIFT_ON == 1
    return when (keyCode) {
        in 29..54 -> {
            val c = ('a' + (keyCode - 29))
            if (shift) c.uppercaseChar().toString() else c.toString()
        }
        62 -> " " // KEYCODE_SPACE
        else -> null
    }
}
