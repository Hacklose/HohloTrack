package com.example.companion

import com.example.companion.pairing.sanitizeCode
import org.junit.Test

class CodeSanitizeTest {
    @Test
    fun keepsOnlyDigitsMaxSix() {
        check(sanitizeCode("12a3b4c5d6e7") == "123456")
    }

    @Test
    fun emptyStaysEmpty() {
        check(sanitizeCode("") == "")
    }

    @Test
    fun nonDigitsBecomeEmpty() {
        check(sanitizeCode("abc") == "")
    }
}
