package com.example.companion.net

import okhttp3.MediaType.Companion.toMediaType
import okhttp3.OkHttpClient
import okhttp3.Protocol
import okhttp3.Response
import okhttp3.ResponseBody.Companion.toResponseBody
import org.junit.Test
import java.io.IOException

class ApiClientErrorTest {
    private fun clientWith(code: Int, body: String = "") = OkHttpClient.Builder()
        .addInterceptor { chain ->
            Response.Builder()
                .request(chain.request())
                .protocol(Protocol.HTTP_1_1)
                .code(code)
                .message("test")
                .body(body.toResponseBody("application/json".toMediaType()))
                .build()
        }
        .build()

    private fun throwingClient() = OkHttpClient.Builder()
        .addInterceptor { throw IOException("offline") }
        .build()

    @Test
    fun testNetworkErrorDoesNotCrash() {
        val result = ApiClient(throwingClient()).claim("http://127.0.0.1:1", "123456")
        check(result is ApiResult.NetworkError) { "expected NetworkError, got $result" }
    }

    @Test
    fun authStatusMapsToAuthError() {
        val result = ApiClient(clientWith(401)).claim("http://127.0.0.1:1", "123456")
        check(result is ApiResult.AuthError) { "expected AuthError, got $result" }
    }

    @Test
    fun otherNon2xxMapsToHttpError() {
        val result = ApiClient(clientWith(500)).claim("http://127.0.0.1:1", "123456")
        check(result == ApiResult.HttpError(500)) { "expected HttpError(500), got $result" }
    }

    @Test
    fun unparsable2xxBodyMapsToNetworkError() {
        val result = ApiClient(clientWith(200, "not json")).claim("http://127.0.0.1:1", "123456")
        check(result is ApiResult.NetworkError) { "expected NetworkError for unparsable body, got $result" }
    }

    @Test
    fun classifyFailureSeam() {
        check(classifyFailure(null) is ApiResult.NetworkError)
        check(classifyFailure(401) is ApiResult.AuthError)
        check(classifyFailure(403) is ApiResult.AuthError)
        check(classifyFailure(500) == ApiResult.HttpError(500))
    }
}
