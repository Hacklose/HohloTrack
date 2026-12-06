package com.example.companion

import com.example.companion.text.notifyJson
import org.json.JSONObject
import org.junit.Test

/** Notification frames ride the pairing channel: {"type":"notify", app/title/body/time}. */
class NotificationReadTest {

    @Test
    fun buildsNotifyFrame() {
        val obj = JSONObject(
            notifyJson(
                app = "com.example.app",
                title = "Пришло сообщение",
                body = "Привет",
                time = 1_700_000_000_000L,
            ),
        )
        check(obj.getString("type") == "notify")
        check(obj.getString("app") == "com.example.app")
        check(obj.getString("title") == "Пришло сообщение")
        check(obj.getString("body") == "Привет")
        check(obj.getLong("time") == 1_700_000_000_000L)
    }
}
