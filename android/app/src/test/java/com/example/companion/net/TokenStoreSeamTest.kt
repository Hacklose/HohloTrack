package com.example.companion.net

import org.junit.Test

class TokenStoreSeamTest {
    @Test
    fun roundTripsServerUrl() {
        val token = StoredToken("d1", "t1", "http://192.168.1.5:8000")
        check(storedTokenFromValues(storedTokenToValues(token)) == token)
    }

    @Test
    fun missingServerUrlDecodesToNull() {
        val decoded = storedTokenFromValues(
            mapOf("device_id" to "d1", "device_token" to "t1", "server_url" to null)
        )
        check(decoded == StoredToken("d1", "t1", null))
    }

    @Test
    fun emptyServerUrlDecodesToNull() {
        val decoded = storedTokenFromValues(
            mapOf("device_id" to "d1", "device_token" to "t1", "server_url" to "")
        )
        check(decoded == StoredToken("d1", "t1", null))
    }

    @Test
    fun missingDeviceOrTokenReturnsNull() {
        check(
            storedTokenFromValues(
                mapOf("device_id" to "d1", "device_token" to null, "server_url" to "http://x")
            ) == null
        )
        check(storedTokenFromValues(emptyMap()) == null)
    }
}
