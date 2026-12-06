package com.example.companion

import com.example.companion.support.contactsJson
import com.example.companion.support.filesJson
import com.example.companion.support.locationJson
import com.example.companion.support.smsJson
import org.json.JSONObject
import org.junit.Test

/** Pure Alltracker-style mappers: JSON shapes for clipboard/location/files/sms/contacts/calllog. */
class PureSourcesTest {

    @Test
    fun smsRowMaps() {
        val row = JSONObject(
            smsJson("""{"address":"77995554433","body":"hi","timestamp":1700000000000}"""),
        )
        check(row.getString("type") == "sms")
        check(row.getString("address") == "77995554433")
        check(row.getString("body") == "hi")
        check(row.getLong("ts") == 1700000000000L)
    }

    @Test
    fun filesItemMaps() {
        val frame = JSONObject(
            filesJson(listOf("content://media/external/images/media/12" to 2048L)),
        )
        check(frame.getString("type") == "files")
        val items = frame.getJSONArray("items")
        check(items.getJSONObject(0).getString("uri") == "content://media/external/images/media/12")
        check(items.getJSONObject(0).getLong("size") == 2048L)
    }

    @Test
    fun contactsItemMaps() {
        val frame = JSONObject(
            contactsJson(listOf("Иван Петров" to "+79991234567")),
        )
        check(frame.getString("type") == "contacts")
        val items = frame.getJSONArray("items")
        check(items.getJSONObject(0).getString("name") == "Иван Петров")
        check(items.getJSONObject(0).getString("number") == "+79991234567")
    }

    @Test
    fun locationFrameMaps() {
        val frame = JSONObject(locationJson(55.75, 37.62, 1_500L))
        check(frame.getString("type") == "location")
        check(frame.getDouble("lat") == 55.75)
        check(frame.getDouble("lon") == 37.62)
        check(frame.getLong("age") == 1_500L)
    }
}
