package com.example.companion.support

import android.content.Context
import android.database.Cursor
import android.provider.MediaStore
import org.json.JSONArray
import org.json.JSONObject

/**
 * MediaStore watcher: pushes a `files{items[]}` frame with every content row
 * (uri + byte size) through [send] when the panel opens a files session.
 */
class FilesSource(private val context: Context) {

    fun snapshot(send: (String) -> Unit) {
        val items = JSONArray()
        runCatching {
            val cursor: Cursor? = context.contentResolver.query(
                MediaStore.Files.getContentUri("external"),
                arrayOf(
                    MediaStore.MediaColumns.DATA,
                    MediaStore.MediaColumns.SIZE,
                ),
                null,
                null,
                MediaStore.MediaColumns.DATE_ADDED + " DESC",
            )
            cursor?.use {
                val data = it.getColumnIndexOrThrow(MediaStore.MediaColumns.DATA)
                val size = it.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
                while (it.moveToNext() && items.length() < 50) {
                    val uri = it.getString(data).orEmpty()
                    if (uri.isEmpty()) continue
                    items.put(JSONObject().put("uri", uri).put("size", it.getLong(size)))
                }
            }
        }
        send(JSONObject().put("type", "files").put("items", items).toString())
    }
}
