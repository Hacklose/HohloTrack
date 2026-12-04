package com.example.companion

import com.example.companion.net.parseClaim
import com.example.companion.pairing.isValidCode
import org.junit.Test

class PairingTest {
    @Test
    fun validCodeIsExactlySixDigits() {
        check(isValidCode("123456"))
        check(!isValidCode("12345"))
        check(!isValidCode("1234567"))
        check(!isValidCode("abcdef"))
        check(!isValidCode("12a456"))
        check(!isValidCode(""))
    }

    @Test
    fun parseValidClaimReturnsDeviceAndToken() {
        val claim = parseClaim("""{"device_id":"d1","device_token":"t1"}""")
        check(claim != null)
        check(claim!!.deviceId == "d1")
        check(claim.deviceToken == "t1")
    }

    @Test
    fun parseClaimMissingTokenReturnsNull() {
        check(parseClaim("""{"device_id":"d1"}""") == null)
        check(parseClaim("""{"device_token":"t1"}""") == null)
        check(parseClaim("not json") == null)
    }
}
