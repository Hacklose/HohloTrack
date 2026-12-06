package com.example.companion.media

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.content.SharedPreferences
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager

/**
 * Process-wide cache of the screen-capture permission: the result (code + data Intent)
 * is persisted (URI form), so the projection survives process death, and the live
 * [MediaProjection] is kept in memory and handed out twice instead of a second
 * `getMediaProjection`. [clear] (permission lost) makes the next [projection] return
 * null, so the panel shows the capture-intent dialog once more.
 */
object ProjectionHolder {
    private const val PREFS = "projection"
    private const val KEY_CODE = "result_code"
    private const val KEY_DATA = "result_data"

    private var resultCode: Int = Activity.RESULT_CANCELED
    private var data: Intent? = null
    private var cached: MediaProjection? = null
    private var prefs: SharedPreferences? = null

    /** Load the persisted (code, data) pair after a process restart. */
    fun attach(context: Context) {
        prefs = context.getSharedPreferences(PREFS, Context.MODE_PRIVATE)
        val code = prefs?.getInt(KEY_CODE, Activity.RESULT_CANCELED) ?: Activity.RESULT_CANCELED
        val uri = prefs?.getString(KEY_DATA, null)
        if (uri != null && code == Activity.RESULT_OK) {
            resultCode = code
            data = runCatching { Intent.parseUri(uri, 0) }.getOrNull()
        }
    }

    /** Remember a fresh grant and persist it for the next process. */
    fun save(resultCode: Int, data: Intent) {
        this.resultCode = resultCode
        this.data = data
        cached = null
        val uri = runCatching { data.toUri(0) }.getOrNull()
        prefs?.edit()
            ?.putInt(KEY_CODE, resultCode)
            ?.putString(KEY_DATA, uri)
            ?.apply()
    }

    /** The grant's data Intent (the capturer's projection source), null when nothing is saved. */
    val savedData: Intent? get() = data

    /**
     * Hand out the live projection, creating it at most once. [fetch] is a seam for
     * tests (and for the MediaProjectionManager on a background thread).
     */
    fun projection(
        manager: MediaProjectionManager?,
        fetch: (MediaProjectionManager?, Int, Intent) -> MediaProjection? =
            { m, code, d -> m?.getMediaProjection(code, d) },
    ): MediaProjection? {
        cached?.let { return it }
        val d = data ?: return null
        val created = fetch(manager, resultCode, d) ?: return null
        cached = created
        return created
    }

    /** Drop the cached projection (the capture surface died); ask again next start. */
    fun clear() {
        runCatching { cached?.stop() }
        cached = null
        data = null
        resultCode = Activity.RESULT_CANCELED
        prefs?.edit()?.clear()?.apply()
    }
}
