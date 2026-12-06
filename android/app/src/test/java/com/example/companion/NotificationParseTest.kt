package com.example.companion

import com.example.companion.text.parseNotification
import org.junit.Test

/** Notification listener splits a posted notification into (title, body) — pure, no runtime. */
class NotificationParseTest {

    @Test
    fun keepsTitleWhenBodyMissing() {
        val (title, body) = parseNotification("Пришло сообщение", null)
        check(title == "Пришло сообщение")
        check(body == "Пришло сообщение")
    }

    @Test
    fun keepsBothParts() {
        val (title, body) = parseNotification("Заголовок", "Текст")
        check(title == "Заголовок")
        check(body == "Текст")
    }
}
