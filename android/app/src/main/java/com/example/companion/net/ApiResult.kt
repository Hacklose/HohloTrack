package com.example.companion.net

/** Typed, non-throwing outcome of an API call. */
sealed class ApiResult<out T> {
    data class Success<T>(val value: T) : ApiResult<T>()
    data object NetworkError : ApiResult<Nothing>()
    data object AuthError : ApiResult<Nothing>()
    data class HttpError(val code: Int) : ApiResult<Nothing>()
}

/**
 * Classify a failure by HTTP status code, or null for an exception / unparsable 2xx body.
 * 401/403 -> [ApiResult.AuthError]; null -> [ApiResult.NetworkError]; else -> [ApiResult.HttpError].
 */
fun classifyFailure(code: Int?): ApiResult<Nothing> = when (code) {
    401, 403 -> ApiResult.AuthError
    null -> ApiResult.NetworkError
    else -> ApiResult.HttpError(code)
}
