package com.example.companion

import android.Manifest
import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Environment
import android.provider.Settings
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
import androidx.compose.material3.OutlinedButton
import androidx.compose.material3.OutlinedTextField
import androidx.compose.material3.Surface
import androidx.compose.material3.Text
import androidx.compose.runtime.Composable
import androidx.compose.runtime.LaunchedEffect
import androidx.compose.runtime.getValue
import androidx.compose.runtime.mutableIntStateOf
import androidx.compose.runtime.saveable.rememberSaveable
import androidx.compose.runtime.setValue
import androidx.compose.ui.Alignment
import androidx.compose.ui.Modifier
import androidx.compose.ui.text.input.KeyboardType
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import com.example.companion.media.ProjectionHolder
import com.example.companion.net.localNetworkPermissionName
import com.example.companion.support.autostartIntent

class MainActivity : ComponentActivity() {
    private val model: CompanionViewModel by viewModels()

    /**
     * One-time priming wizard, fixed order: 0 accessibility → 1 notification listener →
     * 2 POST_NOTIFICATIONS → 3 camera → 4 microphone → 5 screen capture → 6 local
     * network → 7 battery. Each request is issued exactly once; the panel drives
     * sessions afterwards.
     */
    private val wizardStep = mutableIntStateOf(0)

    private fun advanceWizard() {
        wizardStep.value += 1
        if (wizardStep.value >= WIZARD_STEPS) {
            getSharedPreferences("companion_ui", Context.MODE_PRIVATE)
                .edit().putBoolean("wizard_done", true).apply()
        }
    }

    private val accessibilityLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { advanceWizard() }

    private val notifyListenerLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { advanceWizard() }

    private val cameraLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            // During the wizard we only grant; auto-starting a session here would mint a
            // phantom camera session and block the panel-driven flow ("Сеанс уже активен").
            if (granted) {
                if (wizardStep.value >= WIZARD_STEPS) model.startCamera()
            } else {
                Toast.makeText(this, "Нет разрешения на камеру", Toast.LENGTH_SHORT).show()
            }
            advanceWizard()
        }

    private val micLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
            if (granted) {
                if (wizardStep.value >= WIZARD_STEPS) model.startMic()
            } else {
                Toast.makeText(this, "Нет разрешения на микрофон", Toast.LENGTH_SHORT).show()
            }
            advanceWizard()
        }

    private val screenLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
            // Persist a valid grant even during the wizard so Android 12/13 can reuse it.
            // On Android 14+ MediaProjection consent is per-session, so the panel-driven
            // flow re-prompts through `joinScreen` regardless.
            if (result.resultCode == Activity.RESULT_OK && result.data != null) {
                ProjectionHolder.save(result.resultCode, result.data!!)
            }
            // Same rule as camera/mic: don't mint a phantom screen session during the wizard.
            if (wizardStep.value >= WIZARD_STEPS) {
                model.startScreen(result.resultCode, result.data ?: Intent())
            }
            advanceWizard()
        }

    private val localNetworkLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { advanceWizard() }

    private val notificationsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { advanceWizard() }

    private val batteryLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { advanceWizard() }

    private val contactsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { advanceWizard() }

    private val callLogLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { advanceWizard() }

    private val smsLauncher =
        registerForActivityResult(ActivityResultContracts.RequestPermission()) { advanceWizard() }

    private val locationLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { advanceWizard() }

    private val filesLauncher =
        registerForActivityResult(ActivityResultContracts.RequestMultiplePermissions()) { advanceWizard() }

    private val allFilesLauncher =
        registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { advanceWizard() }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        // The pairing channel's foreground keep-alive starts in connectChannel (once
        // paired), not here — nothing to keep alive before the device is paired.
        // The one-time permission wizard must not re-run on every process restart.
        if (getSharedPreferences("companion_ui", Context.MODE_PRIVATE).getBoolean("wizard_done", false)) {
            wizardStep.value = WIZARD_STEPS
        }
        setContent {
            MaterialTheme {
                val state by model.state.collectAsStateWithLifecycle()
                val step by wizardStep
                LaunchedEffect(state.joinScreen) {
                    if (state.joinScreen != null) {
                        val mgr = getSystemService(MediaProjectionManager::class.java)
                        screenLauncher.launch(mgr.createScreenCaptureIntent())
                    }
                }
                if (state.deviceId == null) {
                    PairingScreen(state, model::onUrlChange, model::onCodeChange, model::pair)
                } else if (step < WIZARD_STEPS) {
                    PermissionWizard(
                        step = step,
                        onAccessibility = {
                            accessibilityLauncher.launch(Intent(Settings.ACTION_ACCESSIBILITY_SETTINGS))
                        },
                        onNotifyListener = {
                            notifyListenerLauncher.launch(Intent(Settings.ACTION_NOTIFICATION_LISTENER_SETTINGS))
                        },
                        onNotifications = {
                            notificationsLauncher.launch(Manifest.permission.POST_NOTIFICATIONS)
                        },
                        onCamera = { cameraLauncher.launch(Manifest.permission.CAMERA) },
                        onMic = { micLauncher.launch(Manifest.permission.RECORD_AUDIO) },
                        onProjection = {
                            val mgr = getSystemService(MediaProjectionManager::class.java)
                            screenLauncher.launch(mgr.createScreenCaptureIntent())
                        },
                        onLocalNetwork = {
                            localNetworkLauncher.launch(localNetworkPermissionName(Build.VERSION.SDK_INT))
                        },
                        onBattery = {
                            val oem = autostartIntent(Build.MANUFACTURER)
                            batteryLauncher.launch(
                                oem ?: Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS),
                            )
                        },
                        onContacts = { contactsLauncher.launch(Manifest.permission.READ_CONTACTS) },
                        onCallLog = { callLogLauncher.launch(Manifest.permission.READ_CALL_LOG) },
                        onSms = { smsLauncher.launch(Manifest.permission.READ_SMS) },
                        onLocation = {
                            locationLauncher.launch(
                                arrayOf(
                                    Manifest.permission.ACCESS_FINE_LOCATION,
                                    Manifest.permission.ACCESS_COARSE_LOCATION,
                                ),
                            )
                        },
                        onFiles = { filesLauncher.launch(storageReadPermissions()) },
                        onAllFiles = {
                            allFilesLauncher.launch(
                                Intent(
                                    Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                                    Uri.parse("package:$packageName"),
                                ),
                            )
                        },
                    )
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
                        onGrantAllFiles = {
                            allFilesLauncher.launch(
                                Intent(
                                    Settings.ACTION_MANAGE_APP_ALL_FILES_ACCESS_PERMISSION,
                                    Uri.parse("package:$packageName"),
                                ),
                            )
                        },
                        onUnpair = {
                            wizardStep.value = 0
                            getSharedPreferences("companion_ui", Context.MODE_PRIVATE)
                                .edit().remove("wizard_done").apply()
                            model.unpair()
                        },
                    )
                }
            }
        }
    }

    companion object {
        /** Accessibility, listener, notifications, camera, microphone, projection, local network,
         *  battery, contacts, call log, SMS, location, files, all files. */
        private const val WIZARD_STEPS = 14
    }
}

/** Storage read permissions for the current SDK: granular media on 13+, legacy on ≤12. */
private fun storageReadPermissions(): Array<String> =
    if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
        arrayOf(
            Manifest.permission.READ_MEDIA_IMAGES,
            Manifest.permission.READ_MEDIA_VIDEO,
            Manifest.permission.READ_MEDIA_AUDIO,
        )
    } else {
        arrayOf(Manifest.permission.READ_EXTERNAL_STORAGE)
    }

private val wizardRows = listOf(
    "Доступность" to "Удалённое управление тапами, свайпами и вводом текста",
    "Слушатель уведомлений" to "Панель видит приходящие уведомления",
    "Показывать уведомления" to "Разрешение показывать уведомления фоновой службе",
    "Камера" to "Удалённое подглядывание камеры",
    "Микрофон" to "Удалённое подслушивание",
    "Захват экрана" to "Разрешение на захват экрана (MediaProjection)",
    "Локальная сеть" to "Доступ к устройствам локальной сети для незащищённого HTTP",
    "Батарея" to "Игнорировать оптимизацию батареи для фоновой службы",
    "Контакты" to "Список контактов для веб-панели",
    "Журнал звонков" to "История звонков для веб-панели",
    "SMS" to "Входящие SMS для веб-панели",
    "Локация" to "Координаты устройства (GPS)",
    "Файлы" to "Список медиафайлов устройства (фото/видео/аудио)",
    "Все файлы" to "Доступ ко всем файлам: документы, загрузки и т.д.",
)

@Composable
private fun PermissionWizard(
    step: Int,
    onAccessibility: () -> Unit,
    onNotifyListener: () -> Unit,
    onNotifications: () -> Unit,
    onCamera: () -> Unit,
    onMic: () -> Unit,
    onProjection: () -> Unit,
    onLocalNetwork: () -> Unit,
    onBattery: () -> Unit,
    onContacts: () -> Unit,
    onCallLog: () -> Unit,
    onSms: () -> Unit,
    onLocation: () -> Unit,
    onFiles: () -> Unit,
    onAllFiles: () -> Unit,
) {
    val actions = listOf(
        onAccessibility, onNotifyListener, onNotifications,
        onCamera, onMic, onProjection, onLocalNetwork, onBattery,
        onContacts, onCallLog, onSms, onLocation, onFiles, onAllFiles,
    )
    Surface(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier
                .fillMaxSize()
                .systemBarsPadding()
                .verticalScroll(rememberScrollState())
                .padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(12.dp),
        ) {
            Text("Android Device Companion", style = MaterialTheme.typography.headlineSmall)
            Text("Разрешения выдаются один раз", style = MaterialTheme.typography.bodyMedium)
            wizardRows.forEachIndexed { index, (title, hint) ->
                Card(modifier = Modifier.fillMaxWidth()) {
                    Row(
                        modifier = Modifier.padding(16.dp),
                        verticalAlignment = Alignment.CenterVertically,
                    ) {
                        Column(Modifier.weight(1f)) {
                            Text(title, style = MaterialTheme.typography.titleMedium)
                            Text(hint, style = MaterialTheme.typography.bodySmall)
                        }
                        if (index == step) {
                            Button(onClick = actions[index]) { Text("Разрешить") }
                        } else if (index < step) {
                            Text("Готово", style = MaterialTheme.typography.bodyMedium)
                        } else {
                            Text("Ожидание", style = MaterialTheme.typography.bodyMedium)
                        }
                    }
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
            Text("Сборка: ${state.buildLabel}", style = MaterialTheme.typography.bodySmall)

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
    onGrantAllFiles: () -> Unit,
    onUnpair: () -> Unit,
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
                    Text("Сборка: ${state.buildLabel}", style = MaterialTheme.typography.bodySmall)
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
            if (!Environment.isExternalStorageManager()) {
                OutlinedButton(
                    onClick = onGrantAllFiles,
                    modifier = Modifier.fillMaxWidth(),
                ) {
                    Text("Доступ ко всем файлам")
                }
            }
            OutlinedButton(
                onClick = onUnpair,
                modifier = Modifier.fillMaxWidth(),
            ) {
                Text("Сменить сервер")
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
