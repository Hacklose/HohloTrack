package com.example.companion

import com.example.companion.support.ProjectionRun
import org.junit.Test

class ProjectionRunTest {
    @Test
    fun requestFromIdleMovesToAwaiting() {
        val run = ProjectionRun()
        val id = run.request()
        check(id != null)
        check(run.phase == ProjectionRun.Phase.AWAITING)
        check(run.endReason == null)
    }

    @Test
    fun approveCorrectIdMovesToStarting() {
        val run = ProjectionRun()
        val id = run.request()!!
        check(run.approve(id))
        check(run.phase == ProjectionRun.Phase.STARTING)
    }

    @Test
    fun startedCorrectIdMovesToActive() {
        val run = ProjectionRun()
        val id = run.request()!!
        run.approve(id)
        check(run.started(id))
        check(run.phase == ProjectionRun.Phase.ACTIVE)
    }

    @Test
    fun stopSetsIdleAndEndReason() {
        val run = ProjectionRun()
        val id = run.request()!!
        run.approve(id)
        run.started(id)
        run.stop(id, ProjectionRun.EndReason.DENIED)
        check(run.phase == ProjectionRun.Phase.IDLE)
        check(run.endReason == ProjectionRun.EndReason.DENIED)
    }

    @Test
    fun requestInNonIdleReturnsNull() {
        val run = ProjectionRun()
        run.request()
        check(run.request() == null)
    }
}
