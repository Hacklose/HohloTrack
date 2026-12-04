package com.example.companion.media

/** Support-session lifecycle actions, in the order the device must POST them. */
fun sessionActions(): List<String> = listOf("create", "confirm", "connect", "activate")

/** Media session modes the device can start (text is not a mode). */
fun sessionModes(): Set<String> = setOf("screen", "camera", "mic")
