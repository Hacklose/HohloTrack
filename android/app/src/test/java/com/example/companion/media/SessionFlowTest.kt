package com.example.companion.media

import org.junit.Test

class SessionFlowTest {
    @Test fun actionsInLifecycleOrder() {
        check(sessionActions() == listOf("create", "confirm", "connect", "activate"))
    }

    @Test fun modesAreScreenCameraMic() {
        check(sessionModes() == setOf("screen", "camera", "mic"))
    }
}
