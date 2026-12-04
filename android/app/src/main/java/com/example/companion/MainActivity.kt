package com.example.companion

import android.os.Bundle
import androidx.activity.ComponentActivity
import androidx.activity.compose.setContent
import androidx.activity.viewModels
import androidx.compose.foundation.layout.*
import androidx.compose.foundation.rememberScrollState
import androidx.compose.foundation.verticalScroll
import androidx.compose.material3.*
import androidx.compose.runtime.Composable
import androidx.compose.runtime.getValue
import androidx.compose.ui.Modifier
import androidx.compose.ui.unit.dp
import androidx.lifecycle.compose.collectAsStateWithLifecycle
import androidx.lifecycle.viewmodel.initializer
import androidx.lifecycle.viewmodel.viewModelFactory

class MainActivity : ComponentActivity() {
    private val model: StatusViewModel by viewModels {
        viewModelFactory { initializer { StatusViewModel(SnapshotCollector(AndroidStatusSource(applicationContext))) } }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setContent {
            MaterialTheme {
                val state by model.state.collectAsStateWithLifecycle()
                StatusScreen(state, model::refresh)
            }
        }
    }
}

@Composable
fun StatusScreen(state: StatusUiState, refresh: () -> Unit) {
    val sample = state.snapshot
    val charging = when (sample?.charging) { true -> "Да"; false -> "Нет"; null -> "Неизвестно" }
    val network = when (sample?.network) {
        Transport.WIFI -> "Wi-Fi"
        Transport.CELLULAR -> "Мобильная сеть"
        Transport.ETHERNET -> "Ethernet"
        Transport.NONE -> "Нет подключения"
        Transport.OTHER -> "Другой транспорт"
        else -> "Неизвестно"
    }
    Surface(modifier = Modifier.fillMaxSize()) {
        Column(
            modifier = Modifier.fillMaxSize().systemBarsPadding().verticalScroll(rememberScrollState()).padding(24.dp),
            verticalArrangement = Arrangement.spacedBy(16.dp)
        ) {
            Text("Android Device Companion", style = MaterialTheme.typography.headlineSmall)
            Text("Локальное состояние · 0.1", style = MaterialTheme.typography.labelLarge)
            Card(modifier = Modifier.fillMaxWidth()) {
                Column(Modifier.padding(20.dp), verticalArrangement = Arrangement.spacedBy(12.dp)) {
                    Text("Заряд батареи", style = MaterialTheme.typography.titleMedium)
                    Text(sample?.battery_percent?.let { "$it%" } ?: "Неизвестно", style = MaterialTheme.typography.headlineLarge)
                    Text("Зарядка: $charging")
                    Text("Сеть: $network")
                    Text("Время (UTC): ${sample?.collected_at ?: "Не измерено"}")
                }
            }
            if (state.error) Text("Не удалось обновить. Показан предыдущий снимок, если он есть.", color = MaterialTheme.colorScheme.error)
            Button(onClick = refresh, enabled = !state.loading, modifier = Modifier.fillMaxWidth()) {
                Text(if (state.loading) "Обновление…" else "Обновить")
            }
            Text("Реальные измерения остаются на устройстве.", style = MaterialTheme.typography.bodySmall)
            DemoPanel()
        }
    }
}
