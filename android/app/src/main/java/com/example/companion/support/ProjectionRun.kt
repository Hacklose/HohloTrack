package com.example.companion.support

/** In-memory, main-thread-only state for a single local QA session. */
internal class ProjectionRun {
    enum class Phase { IDLE, AWAITING, STARTING, ACTIVE }
    enum class EndReason { LOCAL, SYSTEM, SCREEN_OFF, TIMEOUT, EXIT, DENIED, ERROR }
    var endReason: EndReason? = null
        private set
    var phase = Phase.IDLE
        private set
    var frames = 0L
        private set
    private var generation = 0L
    fun request(): Long? {
        if (phase != Phase.IDLE) return null
        generation++
        frames = 0
        endReason = null
        phase = Phase.AWAITING
        return generation
    }
    fun approve(id: Long): Boolean {
        if (id != generation || phase != Phase.AWAITING) return false
        phase = Phase.STARTING
        return true
    }
    fun canStart(id: Long) = id == generation && phase == Phase.STARTING
    fun started(id: Long): Boolean {
        if (!canStart(id)) return false
        phase = Phase.ACTIVE
        return true
    }
    fun frame(id: Long): Boolean {
        if (id != generation || phase != Phase.ACTIVE) return false
        frames++
        return true
    }
    fun isCurrent(id: Long) = id == generation && phase != Phase.IDLE
    fun stop(id: Long, reason: EndReason = EndReason.LOCAL) {
        if (!isCurrent(id)) return
        phase = Phase.IDLE
        endReason = reason
    }
}
