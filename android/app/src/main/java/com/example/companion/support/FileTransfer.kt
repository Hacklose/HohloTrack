package com.example.companion.support

import android.content.Context
import android.net.Uri
import android.provider.MediaStore
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Request
import okhttp3.RequestBody
import okio.BufferedSink
import org.json.JSONObject
import java.io.IOException
import java.util.UUID

/**
 * Streams a MediaStore file to the server's one-shot file relay so the panel can
 * download it. Triggered by a `{"type":"fileGet","id":…}` channel frame; on a
 * successful upload it emits `{"type":"fileReady",…}` back over the channel.
 *
 * The bytes are streamed straight from the ContentResolver — never buffered whole
 * in memory — so a large photo or video transfers without an OOM.
 */
class FileTransfer(
    private val context: Context,
    private val client: OkHttpClient,
) {

    private data class Meta(val uri: Uri, val name: String, val size: Long, val mime: String)

    private data class Uploaded(val fileId: String, val name: String, val size: Long, val mime: String)

    /** Kick off an upload for [mediaId]; [send] reports the `fileReady` result. */
    fun request(scope: CoroutineScope, mediaId: String, baseUrl: String, token: String, send: (String) -> Unit) {
        scope.launch {
            val uploaded = withContext(Dispatchers.IO) { upload(mediaId, baseUrl, token) }
            if (uploaded != null) {
                send(fileReadyJson(mediaId, uploaded.fileId, uploaded.name, uploaded.size, uploaded.mime))
            }
        }
    }

    private fun upload(mediaId: String, baseUrl: String, token: String): Uploaded? {
        val meta = resolve(mediaId) ?: return null
        val fileId = UUID.randomUUID().toString()
        val body = object : RequestBody() {
            override fun contentType() = meta.mime.toMediaType()
            override fun contentLength() = meta.size
            override fun writeTo(sink: BufferedSink) {
                val input = context.contentResolver.openInputStream(meta.uri)
                    ?: throw IOException("cannot open ${meta.uri}")
                input.use { inp ->
                    val buf = ByteArray(64 * 1024)
                    while (true) {
                        val n = inp.read(buf)
                        if (n < 0) break
                        sink.write(buf, 0, n)
                    }
                }
            }
        }
        return runCatching {
            val request = Request.Builder()
                .url("${baseUrl.trimEnd('/')}/api/v1/files/$fileId")
                .addHeader("Authorization", "Bearer $token")
                .addHeader("X-File-Name", java.net.URLEncoder.encode(meta.name, "UTF-8"))
                .addHeader("X-File-Mime", meta.mime)
                .post(body)
                .build()
            client.newCall(request).execute().use { resp ->
                if (!resp.isSuccessful) return@runCatching null
            }
            Uploaded(fileId, meta.name, meta.size, meta.mime)
        }.getOrNull()
    }

    /** Resolve a MediaStore row back to a content URI + metadata by its `_ID`. */
    private fun resolve(mediaId: String): Meta? = runCatching {
        val cursor = context.contentResolver.query(
            MediaStore.Files.getContentUri("external"),
            arrayOf(
                MediaStore.MediaColumns.DISPLAY_NAME,
                MediaStore.MediaColumns.SIZE,
                MediaStore.MediaColumns.MIME_TYPE,
            ),
            "${MediaStore.MediaColumns._ID} = ?",
            arrayOf(mediaId),
            null,
        ) ?: return null
        cursor.use {
            if (!it.moveToFirst()) return null
            val name = it.getString(it.getColumnIndexOrThrow(MediaStore.MediaColumns.DISPLAY_NAME)).orEmpty()
            val size = it.getLong(it.getColumnIndexOrThrow(MediaStore.MediaColumns.SIZE))
            val mime = it.getString(it.getColumnIndexOrThrow(MediaStore.MediaColumns.MIME_TYPE))
                .orEmpty().ifEmpty { "application/octet-stream" }
            Meta(Uri.parse("content://media/external/file/$mediaId"), name, size, mime)
        }
    }.getOrNull()

    private fun fileReadyJson(mediaId: String, fileId: String, name: String, size: Long, mime: String): String =
        JSONObject()
            .put("type", "fileReady")
            .put("id", mediaId)
            .put("fileId", fileId)
            .put("name", name)
            .put("size", size)
            .put("mime", mime)
            .toString()
}
