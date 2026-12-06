package com.example.companion.support

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.media.AudioFormat
import android.media.MediaRecorder
import android.media.AudioRecord
import android.util.Base64
import kotlinx.coroutines.CoroutineScope
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.Job
import kotlinx.coroutines.SupervisorJob
import kotlinx.coroutines.isActive
import kotlinx.coroutines.launch

/**
 * Captures the active call with the `VOICE_CALL` source (uplink + downlink in one
 * stream) and streams it as `record{number,seq,data}` chunks; the line state rides
 * the `ACTION_PHONE_STATE_CHANGED` broadcast, so no session join is needed. The
 * stub jar for compileSdk 36 has no `android.telephony.Telephony` holder, so the
 * framework string/int constants are spelled out here.
 */
class CallRecordSource(
    private val context: Context,
    private val send: (String) -> Unit,
) {
    private val scope = CoroutineScope(SupervisorJob() + Dispatchers.IO)
    private var readJob: Job? = null
    private var audioRecord: AudioRecord? = null
    private var totalSamples = 0
    private var seq = 0
    private var number = ""

    private val receiver = object : BroadcastReceiver() {
        override fun onReceive(ctx: Context?, intent: Intent?) {
            val state = intent?.extras?.getInt(EXTRA_PHONE_STATE, CALL_STATE_IDLE) ?: CALL_STATE_IDLE
            val incoming = intent?.getStringExtra(EXTRA_INCOMING_NUMBER)
            when (state) {
                CALL_STATE_RINGING, CALL_STATE_OFFHOOK ->
                    if (callStateIsRecording(
                            ringing = state == CALL_STATE_RINGING,
                            offhook = state == CALL_STATE_OFFHOOK,
                        )
                    ) start(incoming ?: number)
                CALL_STATE_IDLE -> stop()
            }
        }
    }

    fun start() {
        runCatching {
            context.registerReceiver(receiver, IntentFilter(ACTION_PHONE_STATE_CHANGED))
        }
    }

    private fun start(number: String) {
        if (readJob?.isActive == true) return
        this.number = number
        totalSamples = 0
        seq = 0
        runCatching {
            val minBufferSize = AudioRecord.getMinBufferSize(
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
            )
            val record = AudioRecord(
                MediaRecorder.AudioSource.VOICE_CALL,
                SAMPLE_RATE,
                AudioFormat.CHANNEL_IN_MONO,
                AudioFormat.ENCODING_PCM_16BIT,
                if (minBufferSize <= 0) 16384 else minBufferSize * 2,
            )
            record.startRecording()
            audioRecord = record
            readJob = scope.launch {
                val chunk = ShortArray(SAMPLE_RATE)
                while (isActive) {
                    val read = record.read(chunk, 0, chunk.size)
                    if (read <= 0) continue
                    totalSamples += read
                    send(recordAudioJson(number, seq++, pcmBytes(chunk, read)))
                }
                runCatching { record.stop() }
            }
        }
    }

    private fun stop() {
        val job = readJob
        readJob = null
        runCatching { job?.cancel() }
        runCatching { audioRecord?.stop() }
        runCatching { audioRecord?.release() }
        audioRecord = null
        runCatching { send(recordDoneJson(number, recordDoneSeconds(totalSamples))) }
    }

    fun stopAll() {
        stop()
        runCatching { context.unregisterReceiver(receiver) }
    }

    companion object {
        const val ACTION_PHONE_STATE_CHANGED = "android.intent.action.PHONE_STATE"
        const val EXTRA_PHONE_STATE = "state"
        const val EXTRA_INCOMING_NUMBER = "incoming_number"
        const val CALL_STATE_IDLE = 0
        const val CALL_STATE_RINGING = 1
        const val CALL_STATE_OFFHOOK = 2
        private const val SAMPLE_RATE = 8000
    }
}

/** PCM16 mono samples -> little-endian bytes of the first [count] slots. */
private fun pcmBytes(samples: ShortArray, count: Int): String {
    val bytes = ByteArray(count * 2)
    for (i in 0 until count) {
        val v = samples[i].toInt()
        bytes[i * 2] = (v and 0xFF).toByte()
        bytes[i * 2 + 1] = ((v shr 8) and 0xFF).toByte()
    }
    return Base64.encodeToString(bytes, Base64.NO_WRAP)
}
