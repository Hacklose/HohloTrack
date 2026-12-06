package com.example.companion

import com.example.companion.support.callStateIsRecording
import com.example.companion.support.recordAudioJson
import com.example.companion.support.recordDoneJson
import com.example.companion.support.recordDoneSeconds
import org.json.JSONObject
import org.junit.Test

class CallRecordingTest {
    @Test fun audioFramePinsNumberSeqData() {
        val frame = recordAudioJson("+79161234567", 3, "AAA=")
        check(JSONObject(frame).getString("type") == "record")
        check(JSONObject(frame).getString("number") == "+79161234567")
        check(JSONObject(frame).getInt("seq") == 3)
        check(JSONObject(frame).getString("data") == "AAA=")
    }

    @Test fun doneFramePinsSeconds() {
        val frame = recordDoneJson("+79161234567", 42L)
        check(JSONObject(frame).getString("type") == "recordDone")
        check(JSONObject(frame).getLong("seconds") == 42L)
    }

    @Test fun recordingRidesOffhook() {
        check(callStateIsRecording(ringing = true, offhook = false) == false)
        check(callStateIsRecording(ringing = false, offhook = true) == true)
        check(callStateIsRecording(ringing = false, offhook = false) == false)
    }

    @Test fun doneSecondsCountSamplesNotChunks() {
        check(recordDoneSeconds(8_000) == 1L)
        check(recordDoneSeconds(16_000) == 2L)
        check(recordDoneSeconds(3_200) == 0L)
    }
}
