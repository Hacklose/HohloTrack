package com.example.companion

import android.Manifest
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.widget.Toast
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.result.contract.ActivityResultContracts
import androidx.activity.viewModels
import androidx.compose.foundation.layout.Arrangement
import androidx.compose.foundation.layout.Column
import androidx.compose.foundation.layout.Row
import androidx.compose.foundation.layout.Spacer
import androidx.compose.foundation.layout.fillMaxSize
import androidx.compose.foundation.layout.fillMaxWidth
import androidx.compose.foundation.layout.height
import androidx.compose.foundation.layout.heightIn
import androidx.compose.foundation.layout.padding
import androidx.compose.foundation.layout.systemBarsPadding
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.text.KeyboardOptions
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.Button
import androidx.compose.material3.Card
import androidx.compose.material3.CircularProgressIndicator
import androidx.compose.material3.MaterialTheme
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle

class MainActivity : ComponentActivity() {
    private val model: CompanionViewModel by viewModels()

    private val cameraLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) model.startCamera()
            else Toast.makeText(this, "Нет разрешения на камеру", Toast.LENGTH_SHORT).show()
        }

    private val micLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) model.startMic()
            else Toast.makeText(this, "Нет разрешения на микрофон", Toast.LENGTH_SHORT).show()
        }

    private val screenLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            model.startScreen(result.resultCode, result.data ?: Intent())
        }

    private val notificationsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { /* best-effort */ }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        if (Build.VERSION.SDK_INT >= 33) {
            notificationsLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
        }
        setContent {
            MaterialTheme {
                val state by model.state.collectAsStateWithLifecycle()
                LaunchedEffect(state.joinScreen) {
                    if (state.joinScreen != null) {
                        val mgr = getSystemService(MediaProjectionManager::class.java)
                        screenLauncher.launch(mgr.createScreenCaptureIntent())
                    }
                }
                if (state.deviceId == null) {
                    PairingScreen(state, model::onUrlChange, model::onCodeChange, model::pair)
                } else {
                    ConnectedScreen(
                        state = state,
                        onShareScreen = {
                            val mgr = getSystemService(MediaProjectionManager::class.java)
                            screenLauncher.launch(mgr.createScreenCaptureIntent())
                        },
                        onStartCamera = { cameraLauncher.launch(Manifest.permission.CAMERA) },
                        onStartMic = { micLauncher.launch(Manifest.permission.RECORD_AUDIO) },
                        onEndSession = { model.endSession() },
                    )
                }
            }
        }
    }
}

@Composable
private fun PairingScreen(
    state: CompanionUiState,
    onUrlChange: (String) -> Unit,
    onCodeChange: (String) -> Unit,
    onPair: () -> Unit,
) {
    Surface(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text("Android Device Companion", style = MaterialTheme.typography.headlineSmall)
            Text("Привязка устройства к серверу", style = MaterialTheme.typography.bodyMedium)

            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    OutlinedTextField(
                        value = state.serverUrl,
                        onValueChange = onUrlChange,
                        label = { Text("Адрес сервера") },
                        singleLine = true,
                        modifier = Modifier.fillMaxWidth(),
                    )
                    OutlinedTextField(
                        value = state.code,
                        onValueChange = onCodeChange,
                        label = { Text("Код привязки (6 цифр)") },
                        singleLine = true,
                        keyboardOptions = KeyboardOptions(keyboardType = KeyboardType.Number),
                        modifier = Modifier.fillMaxWidth(),
                    )
                    if (state.error != null) {
                        Text(state.error, color = MaterialTheme.colorScheme.error)
                    }
                    Button(
                        onClick = onPair,
                        enabled = !state.pairing,
                        modifier = Modifier.fillMaxWidth(),
                    ) {
                        if (state.pairing) {
                            Row(verticalAlignment = Alignment.CenterVertically) {
                                CircularProgressIndicator(modifier = Modifier.height(16.dp))
                                Spacer(Modifier.height(8.dp))
                                Text("Привязка…")
                            }
                        } else {
                            Text("Подключить")
                        }
                    }
                }
            }
            Text(
                "Сервер должен быть запущен в локальной сети, а код — выдан веб-панелью.",
                style = MaterialTheme.typography.bodySmall,
            )
        }
    }
}

@Composable
private fun ConnectedScreen(
    state: CompanionUiState,
    onShareScreen: () -> Unit,
    onStartCamera: () -> Unit,
    onStartMic: () -> Unit,
    onEndSession: () -> Unit,
) {
    Surface(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp),
        ) {
            Text("Android Device Companion", style = MaterialTheme.typography.headlineSmall)
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(8.dp)) {
                    Text(
                        when (state.connectionState) {
                            ConnectionState.CONNECTED -> "Устройство подключено"
                            ConnectionState.CONNECTING -> "Подключение к серверу…"
                            ConnectionState.DISCONNECTED -> "Нет связи с сервером"
                        },
                        style = MaterialTheme.typography.titleMedium,
                    )
                    Text("ID: ${state.deviceId}", style = MaterialTheme.typography.bodyMedium)
                    Text(
                        when (state.connectionState) {
                            ConnectionState.CONNECTED ->
                                "Телеметрия передаётся на сервер. Управление сеансами (экран/камера/микрофон/текст) — в веб-панели."
                            ConnectionState.CONNECTING -> "Устанавливаем связь с сервером для телеметрии…"
                            ConnectionState.DISCONNECTED -> "Телеметрия не передаётся: нет связи с сервером."
                        },
                        style = MaterialTheme.typography.bodySmall,
                    )
                    if (state.error != null) {
                        Text(state.error, color = MaterialTheme.colorScheme.error)
                    }
                }
            }

            val session = state.activeSession
            Text(
                if (session == null) "Нет активного сеанса" else "${session.mode}: ${session.state}",
                style = MaterialTheme.typography.bodyMedium,
            )

            Button(onClick = onShareScreen, modifier = Modifier.fillMaxWidth()) {
                Text("Поделиться экраном")
            }
            Button(onClick = onStartCamera, modifier = Modifier.fillMaxWidth()) {
                Text("Камера")
            }
            Button(onClick = onStartMic, modifier = Modifier.fillMaxWidth()) {
                Text("Микрофон")
            }
            Button(
                onClick = onEndSession,
                enabled = state.activeSession != null,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("Завершить сеанс")
            }

            if (state.sessionError != null) {
                Text(state.sessionError, color = MaterialTheme.colorScheme.error)
            }

            Text("Журнал", style = MaterialTheme.typography.titleMedium)
            Column(
                modifier = Modifier
                    .fillMaxWidth()
                    .heightIn(max = 240.dp)
                    .verticalScroll(rememberScrollState()),
                verticalArrangement = Arrangement.spacedBy(4.dp),
            ) {
                state.log.forEach { entry ->
                    Text(entry, style = MaterialTheme.typography.bodySmall)
                }
            }
        }
    }
}
