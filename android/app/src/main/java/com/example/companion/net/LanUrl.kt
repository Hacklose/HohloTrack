package com.example.companion.net

import java.net.InetAddress
import java.net.URI

/**
 * True when [url] points at a host reachable only on the local network: private / loopback /
 * link-local IP, or a single-label / `.local` hostname. Used to refuse cleartext HTTP to
 * non-LAN hosts (the device token travels in an `Authorization` header, so it must never be
 * sent in cleartext over the public internet).
 */
fun isLanUrl(url: String): Boolean {
    val host = runCatching { URI(url).host }.getOrNull() ?: return false
    return isLanHost(host)
}

/** True when [host] (as returned by `URI.host`, brackets included for IPv6) is LAN. */
fun isLanHost(host: String): Boolean {
    val h = host.trim().removePrefix("[").removeSuffix("]").trimEnd('.').lowercase()
    if (h.isEmpty()) return false
    if (h.contains(':')) return isLanIpv6(h)
    if (isIpv4Literal(h)) return isLanIpv4(h)
    // Hostname: single-label (no dot) or .local are treated as LAN.
    return !h.contains('.') || h.endsWith(".local")
}

/** True when [url] may be contacted over cleartext: https always; http only to LAN hosts. */
fun cleartextAllowed(url: String): Boolean {
    val scheme = runCatching { URI(url).scheme }.getOrNull()?.lowercase() ?: return false
    return when (scheme) {
        "https" -> true
        "http" -> isLanUrl(url)
        else -> false
    }
}

private fun isIpv4Literal(host: String): Boolean {
    val parts = host.split('.')
    return parts.size == 4 && parts.all { p ->
        p.isNotEmpty() && p.length <= 3 && p.all { it.isDigit() } && p.toIntOrNull() in 0..255
    }
}

private fun isLanIpv4(host: String): Boolean {
    val o = host.split('.').map { it.toInt() }
    return when {
        o[0] == 10 -> true                    // 10.0.0.0/8
        o[0] == 172 && o[1] in 16..31 -> true // 172.16.0.0/12
        o[0] == 192 && o[1] == 168 -> true    // 192.168.0.0/16
        o[0] == 127 -> true                   // 127.0.0.0/8 loopback
        o[0] == 169 && o[1] == 254 -> true    // 169.254.0.0/16 link-local
        else -> false
    }
}

private fun isLanIpv6(host: String): Boolean {
    val bytes = runCatching { InetAddress.getByName(host).address }.getOrNull() ?: return false
    if (bytes.size != 16) return false
    val loopback = bytes[15] == 1.toByte() && bytes.take(15).all { it == 0.toByte() } // ::1
    val linkLocal = (bytes[0].toInt() and 0xff) == 0xfe && (bytes[1].toInt() and 0xff) in 0x80..0xbf // fe80::/10
    val uniqueLocal = (bytes[0].toInt() and 0xff) in 0xfc..0xfd // fc00::/7
    return loopback || linkLocal || uniqueLocal
}
