package com.example.companion.text

import android.app.Notification
import android.service.notification.NotificationListenerService
import android.service.notification.StatusBarNotification
import org.json.JSONObject

/** Serialize one notification frame for the pairing channel (the panel's tile). */
fun notifyJson(app: String, title: String, body: String, time: Long): String =
    JSONObject()
        .put("type", "notify")
        .put("app", app)
        .put("title", title)
        .put("body", body)
        .put("time", time)
        .toString()

/** Pure split of a posted notification into (title, body); a missing body falls back to the title. */
fun parseNotification(title: String?, body: String?): Pair<String, String> =
    title.orEmpty() to (body ?: title.orEmpty())

/** Mirrors posted notifications onto the pairing channel (control mode). */
class NotificationReadService : NotificationListenerService() {

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val extras = sbn.notification.extras
        val (title, body) = parseNotification(
            extras.getCharSequence(Notification.EXTRA_TITLE)?.toString(),
            extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
        )
        channelSend(notifyJson(sbn.packageName, title, body, sbn.postTime))
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification) = Unit

    companion object {
        /** Wiring to the pairing channel (set by the app when the channel opens). */
        var channelSend: (String) -> Unit = {}
    }
}
