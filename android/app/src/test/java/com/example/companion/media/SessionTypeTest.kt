package com.example.companion.media

import org.junit.Test

class SessionTypeTest {
    @Test fun screenMapsToMediaProjection() { check(SessionServiceType.typeName("screen") == "mediaProjection") }
    @Test fun cameraMapsToCamera() { check(SessionServiceType.typeName("camera") == "camera") }
    @Test fun micMapsToMicrophone() { check(SessionServiceType.typeName("mic") == "microphone") }
    @Test fun unknownMapsToNone() { check(SessionServiceType.typeName("bogus") == "none") }
}
