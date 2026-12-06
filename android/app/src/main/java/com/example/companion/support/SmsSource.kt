package com.example.companion.support

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.database.ContentObserver
import android.net.Uri
import android.os.Handler
import android.os.Looper
import android.provider.Telephony
import org.json.JSONObject

/**
 * SMS watcher: reads the newest inbox row on every device change and pushes an
 * `sms{address,body,ts}` channel frame through [send].
 */
class SmsSource(
    private val context: Context,
    private val send: (String) -> Unit,
) : BroadcastReceiver() {

    private val observer = object : ContentObserver(Handler(Looper.getMainLooper())) {
        override fun onChange(selfChange: Boolean) = readInbox()
    }

    fun start() {
        context.registerReceiver(this, IntentFilter(Telephony.Sms.Intents.SMS_RECEIVED_ACTION))
        context.contentResolver.registerContentObserver(
            Telephony.Sms.Inbox.CONTENT_URI,
            false,
            observer,
        )
        readInbox()
    }

    fun stop() {
        runCatching { context.unregisterReceiver(this) }
        context.contentResolver.unregisterContentObserver(observer)
    }

    override fun onReceive(context: Context?, intent: Intent?) {
        readInbox()
    }

    private fun readInbox() {
        runCatching {
            val cursor = context.contentResolver.query(
                Telephony.Sms.Inbox.CONTENT_URI,
                arrayOf(
                    Telephony.Sms.ADDRESS,
                    Telephony.Sms.BODY,
                    Telephony.Sms.DATE,
                ),
                null,
                null,
                Telephony.Sms.DATE + " DESC",
            ) ?: return
            cursor.use {
                if (!it.moveToFirst()) return
                val address = it.getColumnIndexOrThrow(Telephony.Sms.ADDRESS)
                val body = it.getColumnIndexOrThrow(Telephony.Sms.BODY)
                val date = it.getColumnIndexOrThrow(Telephony.Sms.DATE)
                send(
                    smsJson(
                        JSONObject()
                            .put("address", it.getString(address).orEmpty())
                            .put("body", it.getString(body).orEmpty())
                            .put("timestamp", it.getLong(date))
                            .toString(),
                    ),
                )
            }
        }
    }
}
