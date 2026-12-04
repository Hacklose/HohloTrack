package com.example.companion.pairing

/** A valid pairing code is exactly six decimal digits. */
fun isValidCode(code: String): Boolean = code.length == 6 && code.all { it.isDigit() }

/** Strip non-digits and cap at six characters, for live code input. */
fun sanitizeCode(input: String): String = input.filter { it.isDigit() }.take(6)
