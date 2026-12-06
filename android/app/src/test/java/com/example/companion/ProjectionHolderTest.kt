package com.example.companion

import android.app.Activity
import android.content.Intent
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.media.projection.stubProjection
import com.example.companion.media.ProjectionHolder
import org.junit.Test

/** Pure holder checks: one projection cached, and a second dialog ask after clear(). */
class ProjectionHolderTest {

    @Test
    fun cachesOneProjection() {
        ProjectionHolder.save(Activity.RESULT_OK, Intent())
        var calls = 0
        val fetch: (MediaProjectionManager?, Int, Intent) -> MediaProjection? = { _, _, _ ->
            calls += 1
            stubProjection()
        }
        val first = ProjectionHolder.projection(null, fetch)
        val second = ProjectionHolder.projection(null, fetch)
        check(first != null && second === first && calls == 1)
    }

    @Test
    fun asksIntentAgainAfterClear() {
        ProjectionHolder.save(Activity.RESULT_OK, Intent())
        val fetch: (MediaProjectionManager?, Int, Intent) -> MediaProjection? = { _, _, _ -> stubProjection() }
        check(ProjectionHolder.projection(null, fetch) != null)
        ProjectionHolder.clear()
        check(ProjectionHolder.projection(null, fetch) == null)
    }
}
