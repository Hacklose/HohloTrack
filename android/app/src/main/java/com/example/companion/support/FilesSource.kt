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
                    MediaStore.MediaColumns._ID,
                    MediaStore.MediaColumns.DATA,
                    MediaStore.MediaColumns.RELATIVE_PATH,
                    MediaStore.MediaColumns.DISPLAY_NAME,
                    MediaStore.MediaColumns.SIZE,
                    MediaStore.MediaColumns.MIME_TYPE,
                ),
                null,
                null,
                MediaStore.MediaColumns.DATE_ADDED + " DESC",
            )
            cursor?.use {
                val id = it.getColumnIndexOrThrow(MediaStore.MediaColumns._ID)
                val data = it.getColumnIndexOrThrow(MediaStore.MediaColumns.DATA)
                val rel = it.getColumnIndexOrThrow(MediaStore.MediaColumns.RELATIVE_PATH)
                val name = it.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)
                val size = it.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE)
                val mime = it.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE)
                while (it.moveToNext() && items.length() < 50) {
                    val dataPath = it.getString(data).orEmpty()
                    val relPath = it.getString(rel).orEmpty()
                    val displayName = it.getString(name).orEmpty()
                    // Android 10+ nulls DATA; rebuild a readable path from RELATIVE_PATH
                    // + DISPLAY_NAME, falling back to a content URI when neither exists.
                    val uri = when {
                        dataPath.isNotEmpty() -> dataPath
                        displayName.isNotEmpty() -> "/storage/emulated/0/$relPath$displayName"
                        else -> "content://media/external/file/${it.getLong(id)}"
                    }
                    items.put(
                        JSONObject()
                            .put("id", it.getLong(id).toString())
                            .put("uri", uri)
                            .put("name", displayName)
                            .put("size", it.getLong(size))
                            .put("mime", it.getString(mime).orEmpty()),
                    )
                }
            }
        }
        send(JSONObject().put("type", "files").put("items", items).toString())
    }
}
