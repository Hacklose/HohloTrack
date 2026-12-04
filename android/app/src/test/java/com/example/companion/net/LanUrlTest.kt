package com.example.companion.net

import org.junit.Test

class LanUrlTest {
    @Test
    fun privateIpv4IsLan() {
        check(isLanUrl("http://192.168.1.5:8000"))
        check(isLanUrl("http://10.0.0.1:8000"))
        check(isLanUrl("http://172.16.0.1:8000"))
        check(isLanUrl("http://172.31.255.255:8000"))
    }

    @Test
    fun loopbackIsLan() {
        check(isLanUrl("http://127.0.0.1:8000"))
        check(isLanUrl("http://[::1]:8000"))
    }

    @Test
    fun linkLocalIsLan() {
        check(isLanUrl("http://169.254.10.10:8000"))
        check(isLanUrl("http://[fe80::1]:8000"))
    }

    @Test
    fun privateIpv6IsLan() {
        check(isLanUrl("http://[fc00::1]:8000"))
        check(isLanUrl("http://[fd12:3456::1]:8000"))
    }

    @Test
    fun dotLocalHostnameIsLan() {
        check(isLanUrl("http://printer.local:8000"))
    }

    @Test
    fun singleLabelHostnameIsLan() {
        check(isLanUrl("http://companion:8000"))
        check(isLanUrl("http://localhost:8000"))
    }

    @Test
    fun publicIpv4IsNotLan() {
        check(!isLanUrl("http://8.8.8.8:8000"))
        check(!isLanUrl("http://172.32.0.1:8000"))
        check(!isLanUrl("http://172.15.255.255:8000"))
    }

    @Test
    fun publicHostnameIsNotLan() {
        check(!isLanUrl("http://example.com:8000"))
        check(!isLanUrl("http://sub.example.com:8000"))
    }

    @Test
    fun hostClassifierHandlesBracketsAndLiterals() {
        check(isLanHost("[::1]"))
        check(isLanHost("fc00::1"))
        check(!isLanHost("8.8.8.8"))
    }

    @Test
    fun cleartextAllowedForLanHttp() {
        check(cleartextAllowed("http://192.168.1.5:8000"))
    }

    @Test
    fun cleartextRefusedForNonLanHttp() {
        check(!cleartextAllowed("http://8.8.8.8:8000"))
        check(!cleartextAllowed("http://example.com:8000"))
    }

    @Test
    fun cleartextAllowedForHttps() {
        check(cleartextAllowed("https://8.8.8.8:8000"))
        check(cleartextAllowed("https://example.com"))
    }

    @Test
    fun unknownSchemeRefused() {
        check(!cleartextAllowed("ftp://192.168.1.5"))
        check(!cleartextAllowed("not a url"))
    }
}
