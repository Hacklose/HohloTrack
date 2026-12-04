package com.example.companion.pairing

/** A valid pairing code is exactly six decimal digits. */
fun isValidCode(code: String): Boolean = code.length == 6 && code.all { it.isDigit() }
