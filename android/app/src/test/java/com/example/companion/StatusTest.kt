package com.example.companion
import org.junit.Test
class StatusTest {
    @Test fun zero() = StatusChecks.zero()
    @Test fun full() = StatusChecks.full()
    @Test fun scaled() = StatusChecks.scaled()
    @Test fun invalid() = StatusChecks.invalid()
    @Test fun missing() = StatusChecks.missing()
    @Test fun charging() = StatusChecks.charging()
    @Test fun network() = StatusChecks.network()
    @Test fun time() = StatusChecks.time()
    @Test fun metrics() = StatusChecks.metrics()
}
