package com.example.companion

import android.content.Intent
import androidx.compose.ui.platform.LocalContext
import com.example.companion.support.LocalProjectionActivity
import androidx.compose.foundation.layout.*
import androidx.compose.material3.*
import androidx.compose.runtime.*
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL

private suspend fun sendSynthetic(): String = withContext(Dispatchers.IO) {
    val url = URL(BuildConfig.DEMO_API_URL)
    require(url.protocol == "http" && url.host == "127.0.0.1" && url.path == "/demo/snapshot")
    val connection = url.openConnection() as HttpURLConnection
    try {
        connection.requestMethod = "POST"
        connection.instanceFollowRedirects = false
        connection.connectTimeout = 3000
        connection.readTimeout = 5000
        connection.doOutput = true
        connection.setRequestProperty("Content-Type", "application/json")
        val payload = """{"battery_percent":68,"network":"wifi"}""".toByteArray(Charsets.UTF_8)
        connection.setFixedLengthStreamingMode(payload.size)
        connection.outputStream.use { it.write(payload) }
        check(connection.responseCode == 201) { "Demo HTTP error" }
        val data = connection.inputStream.bufferedReader(Charsets.UTF_8).use { JSONObject(it.readText()) }
        check(data.getInt("battery_percent") == 68 && data.getString("network") == "wifi")
        "UUID: ${data.getString("id")}\nUTC: ${data.getString("collected_at")}"
    } finally { connection.disconnect() }
}

@Composable
fun DemoPanel() {
    val context = LocalContext.current
    val scope = rememberCoroutineScope()
    var busy by remember { mutableStateOf(false) }
    var result by remember { mutableStateOf("") }
    Card(Modifier.fillMaxWidth()) {
        Column(Modifier.padding(16.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
            Text("DEBUG · Синтетический снимок", style = MaterialTheme.typography.titleMedium)
            Text("Только фиксированные 68% и wifi. Реальные измерения не используются.")
            Button(enabled = !busy, onClick = {
                busy = true
                result = "Отправка…"
                scope.launch {
                    try { result = sendSynthetic() }
                    catch (e: CancellationException) { throw e }
                    catch (_: Exception) { result = "Ошибка отправки. Проверьте demo-api и adb reverse." }
                    finally { busy = false }
                }
            }) { Text("Отправить тестовый снимок") }
            if (result.isNotEmpty()) Text(result)
            OutlinedButton(onClick = { context.startActivity(Intent(context, LocalProjectionActivity::class.java)) }) { Text("Stage 27 · Локальная проверка экрана") }
        }
    }
}
