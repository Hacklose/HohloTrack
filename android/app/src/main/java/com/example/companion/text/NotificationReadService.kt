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

    /** content -> times sent; identical notifications beyond the limit are not re-sent. */
    private val sentCounts = HashMap<String, Int>()

    override fun onNotificationPosted(sbn: StatusBarNotification) {
        val extras = sbn.notification.extras
        val (title, body) = parseNotification(
            extras.getCharSequence(Notification.EXTRA_TITLE)?.toString(),
            extras.getCharSequence(Notification.EXTRA_TEXT)?.toString(),
        )
        // Dedupe at the source so a re-firing notification stops being transmitted
        // (and stops waking the radio) after the same app+title+body was sent 3 times.
        if (sentCounts.size > NOTIFY_CACHE_LIMIT) sentCounts.clear()
        val key = "${sbn.packageName}\u0000$title\u0000$body"
        val count = (sentCounts[key] ?: 0) + 1
        if (count > NOTIFY_REPEAT_LIMIT) return
        sentCounts[key] = count
        channelSend(notifyJson(sbn.packageName, title, body, sbn.postTime))
    }

    override fun onNotificationRemoved(sbn: StatusBarNotification) = Unit

    companion object {
        /** Wiring to the pairing channel (set by the app when the channel opens). */
        var channelSend: (String) -> Unit = {}

        /** Send the same notification at most this many times, then suppress copies. */
        private const val NOTIFY_REPEAT_LIMIT = 3

        /** Bound the dedup cache so a long-lived service never grows without limit. */
        private const val NOTIFY_CACHE_LIMIT = 200
    }
}
