package com.example.companion

import com.example.companion.net.ApiResult
import com.example.companion.net.SnapshotSender
import kotlinx.coroutines.CoroutineDispatcher
import kotlinx.coroutines.ExperimentalCoroutinesApi
import kotlinx.coroutines.cancelAndJoin
import kotlinx.coroutines.test.runTest
import okhttp3.OkHttpClient
import org.junit.Test
import kotlin.coroutines.CoroutineContext

class SnapshotSenderDispatcherTest {
    /** Runs dispatched blocks inline, recording that the dispatcher was used. */
    private class RecordingDispatcher : CoroutineDispatcher() {
        var dispatched = 0
            private set

        override fun dispatch(context: CoroutineContext, block: Runnable) {
            dispatched++
            block.run()
        }
    }

    /** Records that the blocking POST executed; returns success without any real network I/O. */
    private class RecordingSender(dispatcher: CoroutineDispatcher) :
        SnapshotSender("http://127.0.0.1:1", OkHttpClient(), dispatcher) {
        val calls = mutableListOf<ApiResult<Unit>>()
        override fun post(token: String, snapshot: DeviceSnapshot): ApiResult<Unit> {
            calls += ApiResult.Success(Unit)
            return ApiResult.Success(Unit)
        }
    }

    /** Returns AuthError so the periodic loop must stop instead of retrying a bad token. */
    private class AuthErrorSender(dispatcher: CoroutineDispatcher) :
        SnapshotSender("http://127.0.0.1:1", OkHttpClient(), dispatcher) {
        var calls = 0
            private set
        override fun post(token: String, snapshot: DeviceSnapshot): ApiResult<Unit> {
            calls++
            return ApiResult.AuthError
        }
    }

    private fun snapshot() = DeviceSnapshot(50, true, Transport.WIFI, "2026-01-01T00:00:00Z")

    @Test
    fun blockingPostRunsThroughInjectedDispatcher() = runTest {
        val dispatcher = RecordingDispatcher()
        val sender = RecordingSender(dispatcher)
        val results = mutableListOf<ApiResult<Unit>>()
        val job = sender.startPeriodic(
            scope = backgroundScope,
            token = "t",
            snapshot = { snapshot() },
            intervalMs = 1_000,
            onResult = { results += it },
        )
        testScheduler.runCurrent()
        check(sender.calls.size == 1) { "expected one POST, got ${sender.calls.size}" }
        check(dispatcher.dispatched >= 1) { "POST did not run through the injected dispatcher" }
        check(results == listOf(ApiResult.Success(Unit)))
        job.cancel()
    }

    @Test
    fun periodicLoopStopsWhenScopeCancelled() = runTest {
        val dispatcher = RecordingDispatcher()
        val sender = RecordingSender(dispatcher)
        val job = sender.startPeriodic(
            scope = backgroundScope,
            token = "t",
            snapshot = { snapshot() },
            intervalMs = 1_000,
        )
        testScheduler.runCurrent()
        check(sender.calls.size == 1)
        job.cancelAndJoin()
        val callsAfterCancel = sender.calls.size
        testScheduler.runCurrent()
        check(sender.calls.size == callsAfterCancel) { "loop kept posting after cancellation" }
    }

    @OptIn(ExperimentalCoroutinesApi::class)
    @Test
    fun periodicLoopStopsOnAuthError() = runTest {
        val dispatcher = RecordingDispatcher()
        val sender = AuthErrorSender(dispatcher)
        val results = mutableListOf<ApiResult<Unit>>()
        val job = sender.startPeriodic(
            scope = backgroundScope,
            token = "t",
            snapshot = { snapshot() },
            intervalMs = 1_000,
            onResult = { results += it },
        )
        testScheduler.runCurrent()
        // Advance well past several intervals: a `continue` regression would POST again after
        // the delay, so the loop must have broken immediately on AuthError.
        testScheduler.advanceTimeBy(5_000)
        check(sender.calls == 1) { "loop must stop on AuthError, got ${sender.calls} posts" }
        check(results == listOf<ApiResult<Unit>>(ApiResult.AuthError))
        job.cancel()
    }
}
