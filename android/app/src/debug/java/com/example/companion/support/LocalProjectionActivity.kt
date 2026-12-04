package com.example.companion.support

import android.Manifest
import android.app.Activity
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.media.projection.MediaProjectionManager
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.SystemClock
import android.widget.Button
import android.widget.LinearLayout
import android.widget.TextView
import androidx.activity.ComponentActivity
import androidx.activity.result.contract.ActivityResultContracts
import androidx.lifecycle.Lifecycle

// Debug-only local QA. No media is displayed, read, saved, encoded or transmitted.
internal object LocalProjection {
    val run = ProjectionRun()
    var startedAt = 0L
}

class LocalProjectionActivity : ComponentActivity() {
    private val handler = Handler(Looper.getMainLooper())
    private var token: Long? = null
    private var pending: Intent? = null
    private var message: String? = null
    private lateinit var status: TextView
    private lateinit var start: Button
    private lateinit var stop: Button
    private lateinit var pattern: TextView
    private lateinit var changePattern: Button
    private var alternate = false
    private val consent = registerForActivityResult(ActivityResultContracts.StartActivityForResult()) { result ->
        val id = token ?: return@registerForActivityResult
        val data = result.data
        if (result.resultCode == Activity.RESULT_OK && data != null && LocalProjection.run.approve(id)) {
            pending = data
            if (lifecycle.currentState.isAtLeast(Lifecycle.State.RESUMED)) dispatch()
        } else {
            end(ProjectionRun.EndReason.DENIED)
            message = "Согласие не получено. Кадры не захватываются."
        }
    }
    private val notificationPermission = registerForActivityResult(ActivityResultContracts.RequestPermission()) { granted ->
        message = if (granted) "Нажмите «Начать проверку»." else "Для этой проверки необходимо видимое уведомление."
    }
    private val ticker = object : Runnable {
        override fun run() {
            val run = LocalProjection.run
            if (run.phase == ProjectionRun.Phase.IDLE && pending == null) token = null
            start.isEnabled = run.phase == ProjectionRun.Phase.IDLE
            stop.isEnabled = run.phase != ProjectionRun.Phase.IDLE
            changePattern.isEnabled = run.phase == ProjectionRun.Phase.ACTIVE
            status.text = when (run.phase) {
                ProjectionRun.Phase.IDLE -> message ?: "Остановлено. Причина: ${reasonLabel(run.endReason)} · кадров: ${run.frames}"
                ProjectionRun.Phase.AWAITING -> "Ожидается системное согласие"
                ProjectionRun.Phase.STARTING -> "Подготовка локальной проверки"
                ProjectionRun.Phase.ACTIVE -> "Локальная проверка активна · кадров: ${run.frames} · ${(SystemClock.elapsedRealtime() - LocalProjection.startedAt).coerceAtLeast(0L) / 1000} / 60 с"
            }
            handler.postDelayed(this, 250)
        }
    }
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        val layout = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            val pad = (resources.displayMetrics.density * 24).toInt()
            setPadding(pad, pad * 2, pad, pad)
        }
        layout.addView(TextView(this).apply {
            text = "Stage 27 · Локальная проверка\nПолучатель: отсутствует\nРежим: счётчик кадров. Без доступа к пикселям, записи и передачи. При выходе с этого экрана проверка завершается."
            textSize = 18f
        })
        status = TextView(this).apply { textSize = 16f }
        layout.addView(status)
        start = Button(this).apply { text = "Начать проверку"; setOnClickListener { requestConsent() } }
        stop = Button(this).apply { text = "Завершить"; setOnClickListener { end() } }
        layout.addView(start); layout.addView(stop)
        pattern = TextView(this).apply {
            text = "Тестовое изображение A"; textSize = 20f
            setTextColor(Color.WHITE); setBackgroundColor(Color.rgb(35, 69, 125))
            setPadding(pad, pad, pad, pad)
        }
        layout.addView(pattern)
        changePattern = Button(this).apply {
            text = "Изменить тестовое изображение"
            isEnabled = false
            setOnClickListener {
                alternate = !alternate
                pattern.text = if (alternate) "Тестовое изображение B" else "Тестовое изображение A"
                pattern.setBackgroundColor(if (alternate) Color.rgb(128, 45, 60) else Color.rgb(35, 69, 125))
            }
        }
        layout.addView(changePattern)
        setContentView(layout)
    }
    private fun requestConsent() {
        message = null
        if (Build.VERSION.SDK_INT >= 33 && checkSelfPermission(Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
            notificationPermission.launch(Manifest.permission.POST_NOTIFICATIONS)
            return
        }
        token = LocalProjection.run.request() ?: return
        start.isEnabled = false
        try {
            consent.launch(checkNotNull(getSystemService(MediaProjectionManager::class.java)).createScreenCaptureIntent())
        } catch (_: RuntimeException) { end(ProjectionRun.EndReason.ERROR) }
    }
    private fun dispatch() {
        val id = token ?: return
        val data = pending ?: return
        pending = null
        if (!LocalProjection.run.canStart(id)) return
        try {
            startForegroundService(Intent(this, LocalProjectionService::class.java)
                .putExtra("consent", data).putExtra("run", id))
        } catch (_: RuntimeException) { end(ProjectionRun.EndReason.ERROR) }
    }
    override fun onPostResume() { super.onPostResume(); dispatch() }
    override fun onStart() { super.onStart(); handler.post(ticker) }
    override fun onStop() {
        handler.removeCallbacks(ticker)
        // System consent itself may cover the activity. Only that waiting phase is allowed.
        if (LocalProjection.run.phase != ProjectionRun.Phase.AWAITING) end(ProjectionRun.EndReason.EXIT)
        super.onStop()
    }
    override fun onDestroy() { end(ProjectionRun.EndReason.EXIT); handler.removeCallbacks(ticker); super.onDestroy() }
    private fun reasonLabel(reason: ProjectionRun.EndReason?): String = when (reason) {
        ProjectionRun.EndReason.LOCAL -> "остановлено пользователем"
        ProjectionRun.EndReason.SYSTEM -> "системная остановка"
        ProjectionRun.EndReason.SCREEN_OFF -> "экран выключен"
        ProjectionRun.EndReason.TIMEOUT -> "истекло время"
        ProjectionRun.EndReason.EXIT -> "выход из экрана"
        ProjectionRun.EndReason.DENIED -> "нет согласия"
        ProjectionRun.EndReason.ERROR -> "ошибка запуска"
        null -> "сеанс не запускался"
    }
    private fun end(reason: ProjectionRun.EndReason = ProjectionRun.EndReason.LOCAL) {
        val id = token ?: return
        val wasRunning = LocalProjection.run.isCurrent(id) && (LocalProjection.run.phase == ProjectionRun.Phase.STARTING || LocalProjection.run.phase == ProjectionRun.Phase.ACTIVE)
        LocalProjection.run.stop(id, reason)
        pending = null
        token = null
        if (wasRunning) stopService(Intent(this, LocalProjectionService::class.java))
    }
}
