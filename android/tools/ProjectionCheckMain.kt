package com.example.companion.support

fun main() {
    val run = ProjectionRun()
    check(!run.approve(0)); println("PASS unsolicited consent rejected")
    val a = run.request()!!
    check(run.request() == null); println("PASS parallel request rejected")
    run.stop(a)
    check(!run.approve(a)); println("PASS stopped consent cannot restart")
    val b = run.request()!!
    check(b != a && run.approve(b) && !run.approve(b)); println("PASS fresh and single-use approval")
    check(run.started(b) && !run.started(b)); println("PASS single start")
    check(run.frame(b) && run.frames == 1L)
    run.stop(a)
    check(run.phase == ProjectionRun.Phase.ACTIVE); println("PASS stale stop ignored")
    run.stop(b)
    check(!run.frame(b) && run.frames == 1L); println("PASS no frames after stop")
    val c = run.request()!!
    check(run.frames == 0L && !run.approve(b))
    run.stop(c)
    check(run.phase == ProjectionRun.Phase.IDLE); println("PASS new request resets and denial stops")
    val d = run.request()!!
    check(run.approve(d) && run.started(d))
    check(!run.isCurrent(b) && run.isCurrent(d)); println("PASS stale notification cannot target new session")
    run.stop(d, ProjectionRun.EndReason.SCREEN_OFF)
    check(run.endReason == ProjectionRun.EndReason.SCREEN_OFF && !run.isCurrent(d)); println("PASS screen off ends session")
    run.stop(d, ProjectionRun.EndReason.SYSTEM)
    check(run.endReason == ProjectionRun.EndReason.SCREEN_OFF); println("PASS first stop reason preserved")
    val e = run.request()!!
    check(run.endReason == null && run.approve(e) && run.started(e))
    run.stop(d, ProjectionRun.EndReason.TIMEOUT)
    check(run.isCurrent(e) && run.endReason == null); println("PASS stale timeout ignored")
    run.stop(e, ProjectionRun.EndReason.TIMEOUT)
    check(!run.frame(e) && run.endReason == ProjectionRun.EndReason.TIMEOUT); println("PASS timeout rejects later frames")
}
