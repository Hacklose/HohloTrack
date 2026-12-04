package com.example.companion
fun main() {
    val tests = listOf(StatusChecks::zero, StatusChecks::full, StatusChecks::scaled,
        StatusChecks::invalid, StatusChecks::missing, StatusChecks::charging,
        StatusChecks::network, StatusChecks::time)
    tests.forEach { it(); println("PASS ${it.name}") }
    println("${tests.size} checks passed")
}
