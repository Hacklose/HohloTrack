package com.example.companion.support

import android.content.Context
import android.database.Cursor
import android.provider.ContactsContract
import org.json.JSONArray
import org.json.JSONObject

/** Contacts + call-log watcher: pushes `contacts{items[]}` / `calllog{items[]}` frames. */
class ContactsSource(private val context: Context) {

    fun snapshotContacts(send: (String) -> Unit) {
        val arr = JSONArray()
        runCatching {
            val cursor: Cursor? = context.contentResolver.query(
                ContactsContract.CommonDataKinds.Phone.CONTENT_URI,
                arrayOf(
                    ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME,
                    ContactsContract.CommonDataKinds.Phone.NUMBER,
                ),
                null,
                null,
                null,
            )
            cursor?.use {
                val name = it.getColumnIndexOrThrow(ContactsContract.CommonDataKinds.Phone.DISPLAY_NAME)
                val number = it.getColumnIndexOrThrow(ContactsContract.CommonDataKinds.Phone.NUMBER)
                while (it.moveToNext() && arr.length() < 50) {
                    arr.put(
                        JSONObject()
                            .put("name", it.getString(name).orEmpty())
                            .put("number", it.getString(number).orEmpty()),
                    )
                }
            }
        }
        send(contactsJsonArr(arr))
    }

    fun snapshotCallLog(send: (String) -> Unit) {
        val arr = JSONArray()
        runCatching {
            val cursor: Cursor? = context.contentResolver.query(
                android.provider.CallLog.Calls.CONTENT_URI,
                arrayOf(
                    android.provider.CallLog.Calls.NUMBER,
                    android.provider.CallLog.Calls.DURATION,
                    android.provider.CallLog.Calls.DATE,
                ),
                null,
                null,
                android.provider.CallLog.Calls.DATE + " DESC",
            )
            cursor?.use {
                val number = it.getColumnIndexOrThrow(android.provider.CallLog.Calls.NUMBER)
                val duration = it.getColumnIndexOrThrow(android.provider.CallLog.Calls.DURATION)
                val date = it.getColumnIndexOrThrow(android.provider.CallLog.Calls.DATE)
                while (it.moveToNext() && arr.length() < 50) {
                    arr.put(
                        JSONObject()
                            .put("number", it.getString(number).orEmpty())
                            .put("duration", it.getLong(duration))
                            .put("ts", it.getLong(date)),
                    )
                }
            }
        }
        send(JSONObject().put("type", "calllog").put("items", arr).toString())
    }

    private fun contactsJsonArr(arr: JSONArray): String =
        JSONObject().put("type", "contacts").put("items", arr).toString()
}
