package com.example.companion.support

import org.json.JSONArray
import org.json.JSONObject

/** Serialize one SMS row for the pairing channel. */
fun smsJson(sms: String): String =
    runCatching {
        val src = JSONObject(sms)
        JSONObject()
            .put("type", "sms")
            .put("address", src.optString("address"))
            .put("body", src.optString("body"))
            .put("ts", src.optLong("timestamp"))
            .toString()
    }.getOrDefault("""{"type":"sms","address":"","body":"","ts":0}""")

/** Serialize a MediaStore file list (`uri` + byte size) as the channel `files{items[]}` frame. */
fun filesJson(items: List<Pair<String, Long>>): String {
    val arr = JSONArray()
    items.forEach { (uri, size) ->
        arr.put(JSONObject().put("uri", uri).put("size", size))
    }
    return JSONObject().put("type", "files").put("items", arr).toString()
}

/** Serialize a contact list (`name` + `number`) as the channel `contacts{items[]}` frame. */
fun contactsJson(items: List<Pair<String, String>>): String {
    val arr = JSONArray()
    items.forEach { (name, number) ->
        arr.put(JSONObject().put("name", name).put("number", number))
    }
    return JSONObject().put("type", "contacts").put("items", arr).toString()
}

/** One location fix (lat/lon degrees + age of the passive provider fix) as a channel frame. */
fun locationJson(lat: Double, lon: Double, ageMs: Long): String =
    JSONObject()
        .put("type", "location")
        .put("lat", lat)
        .put("lon", lon)
        .put("age", ageMs)
        .toString()
