package com.example.companion.net

import org.json.JSONObject
import org.junit.Test

class SignalJsonTest {
    @Test fun offerHasTypeOfferAndSdp() {
        val obj = JSONObject(offerJson("offer", "v=0"))
        check(obj.getString("type") == "offer")
        check(obj.getJSONObject("sdp").getString("type") == "offer")
        check(obj.getJSONObject("sdp").getString("sdp") == "v=0")
    }
    @Test fun answerHasTypeAnswer() {
        val obj = JSONObject(answerJson("answer", "v=0"))
        check(obj.getString("type") == "answer")
        check(obj.getJSONObject("sdp").getString("type") == "answer")
        check(obj.getJSONObject("sdp").getString("sdp") == "v=0")
    }
    @Test fun iceNullMidIsJsonNull() {
        val obj = JSONObject(iceJson(null, 0, "candidate:1"))
        check(obj.getString("type") == "ice")
        val candidate = obj.getJSONObject("candidate")
        check(candidate.isNull("sdpMid"))
        check(candidate.getInt("sdpMLineIndex") == 0)
        check(candidate.getString("candidate") == "candidate:1")
    }
    @Test fun iceWithMid() {
        val obj = JSONObject(iceJson("0", 1, "candidate:2"))
        check(obj.getString("type") == "ice")
        check(obj.getJSONObject("candidate").getString("sdpMid") == "0")
        check(obj.getJSONObject("candidate").getInt("sdpMLineIndex") == 1)
        check(obj.getJSONObject("candidate").getString("candidate") == "candidate:2")
    }
    @Test fun byeIsPlain() {
        check(JSONObject(byeJson()).getString("type") == "bye")
    }
}
