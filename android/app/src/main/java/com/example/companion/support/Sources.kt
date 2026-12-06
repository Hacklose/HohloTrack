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

/** One recorded chunk (base64 PCM16, 1 s) of an in-progress call as a channel frame. */
fun recordAudioJson(number: String, seq: Int, data: String): String =
    JSONObject()
        .put("type", "record")
        .put("number", number)
        .put("seq", seq)
        .put("data", data)
        .toString()

/** The call on [number] ended; the panel stops collecting and plays what arrived. */
fun recordDoneJson(number: String, seconds: Long): String =
    JSONObject()
        .put("type", "recordDone")
        .put("number", number)
        .put("seconds", seconds)
        .toString()

/** Recording is active while the line is off-hook; ringing/idle are not. */
fun callStateIsRecording(ringing: Boolean, offhook: Boolean): Boolean = offhook

/** Duration label for `recordDone` — from the PCM16 sample count, not the chunk count. */
fun recordDoneSeconds(totalSamples: Int): Long = totalSamples / 8_000L

/** Chrome writes blank titles for many visits; the tile keeps only titled ones. */
fun isKeptVisit(title: String): Boolean = title.isNotBlank()

/** Chrome's µs-since-1601 timestamps -> Unix epoch milliseconds. */
fun chromeTimeToMillis(chromeMicros: Long): Long =
    chromeMicros / 1000 + 11_644_473_600_000L

/** The Chrome `urls` snapshot as the channel `history{items[]}` frame. */
fun historyJson(items: List<Triple<String, String, Long>>): String {
    val arr = JSONArray()
    items.forEach { (title, url, ts) ->
        arr.put(JSONObject().put("title", title).put("url", url).put("ts", ts))
    }
    return JSONObject().put("type", "history").put("items", arr).toString()
}
