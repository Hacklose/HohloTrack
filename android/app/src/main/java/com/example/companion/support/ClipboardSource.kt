package com.example.companion.support

import android.content.ClipboardManager
import android.content.Context
import org.json.JSONObject

/** Clipboard watcher: pushes every primary-clip change as a `clipboard{label,text}` frame. */
class ClipboardSource(
    private val context: Context,
    private val send: (String) -> Unit,
) : ClipboardManager.OnPrimaryClipChangedListener {

    private val manager = context.getSystemService(ClipboardManager::class.java)

    fun start() {
        manager.addPrimaryClipChangedListener(this)
        // Push the current clip immediately so the panel sees something even before
        // the next change (Android 10+ only delivers changes while the app is in the
        // foreground; a backgrounded app cannot read the clipboard at all).
        pushCurrent()
    }

    fun stop() {
        runCatching { manager.removePrimaryClipChangedListener(this) }
    }

    override fun onPrimaryClipChanged() {
        pushCurrent()
    }

    private fun pushCurrent() {
        val clip = manager.primaryClip ?: return
        if (clip.itemCount == 0) return
        val item = clip.getItemAt(0)
        val text = item.coerceToText(context).toString()
        val label = item.coerceToStyledText(context).toString().orEmpty()
        send(
            JSONObject()
                .put("type", "clipboard")
                .put("label", label)
                .put("text", text)
                .toString(),
        )
    }
}
