package com.example.companion

import androidx.lifecycle.ViewModel
import androidx.lifecycle.viewModelScope
import kotlinx.coroutines.CancellationException
import kotlinx.coroutines.Dispatchers
import kotlinx.coroutines.flow.MutableStateFlow
import kotlinx.coroutines.flow.StateFlow
import kotlinx.coroutines.flow.asStateFlow
import kotlinx.coroutines.launch
import kotlinx.coroutines.withContext

data class StatusUiState(val snapshot: DeviceSnapshot? = null, val loading: Boolean = false, val error: Boolean = false)

class StatusViewModel(private val collector: SnapshotCollector) : ViewModel() {
    private val mutableState = MutableStateFlow(StatusUiState())
    val state: StateFlow<StatusUiState> = mutableState.asStateFlow()
    init { refresh() }

    fun refresh() {
        if (mutableState.value.loading) return
        mutableState.value = mutableState.value.copy(loading = true, error = false)
        viewModelScope.launch {
            try {
                val snapshot = withContext(Dispatchers.IO) { collector.collect() }
                mutableState.value = StatusUiState(snapshot = snapshot)
            } catch (e: CancellationException) {
                throw e
            } catch (_: Exception) {
                mutableState.value = mutableState.value.copy(loading = false, error = true)
            }
        }
    }
}
