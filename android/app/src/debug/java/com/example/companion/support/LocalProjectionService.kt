package com.example.companion.support

import android.app.*
import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.IntentFilter
import android.net.Uri
import android.os.Build
import android.content.pm.ServiceInfo
import android.graphics.PixelFormat
import android.hardware.display.DisplayManager
import android.hardware.display.VirtualDisplay
import android.media.ImageReader
import android.media.projection.MediaProjection
import android.media.projection.MediaProjectionManager
import android.os.Handler
import android.os.IBinder
import android.os.Looper
import android.os.SystemClock

/** Debug-only, foreground, time-limited frame counter. Never reads image planes. */
class LocalProjectionService : Service() {
    private val handler = Handler(Looper.getMainLooper())
    private var token: Long? = null
    private var projection: MediaProjection? = null
    private var display: VirtualDisplay? = null
    private var reader: ImageReader? = null
    private var screenReceiverRegistered = false
    private val timeout = Runnable { finish(ProjectionRun.EndReason.TIMEOUT) }
    private val callback = object : MediaProjection.Callback() {
        override fun onStop() { finish(ProjectionRun.EndReason.SYSTEM) }
    }
    private val screenReceiver = object : BroadcastReceiver() {
        override fun onReceive(context: Context?, intent: Intent?) {
            if (intent?.action == Intent.ACTION_SCREEN_OFF) finish(ProjectionRun.EndReason.SCREEN_OFF)
        }
    }
    override fun onBind(intent: Intent?): IBinder? = null
    @Suppress("DEPRECATION")
    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        if (intent?.action == "local.stop") {
            val requestedId = intent.getLongExtra("run", -1L)
            if (token == null) stopSelf()
            else if (token == requestedId) finish(ProjectionRun.EndReason.LOCAL)
            return START_NOT_STICKY
        }
        if (token != null) return START_NOT_STICKY
        val id = intent?.getLongExtra("run", -1L) ?: -1L
        val data = intent?.getParcelableExtra<Intent>("consent")
        if (data == null || !LocalProjection.run.canStart(id)) { stopSelf(); return START_NOT_STICKY }
        token = id
        try {
            val nm = checkNotNull(getSystemService(NotificationManager::class.java))
            nm.createNotificationChannel(NotificationChannel("projection_qa", "Локальная проверка экрана", NotificationManager.IMPORTANCE_LOW))
            val stopRequest = Intent(this, LocalProjectionService::class.java)
                .setAction("local.stop").setData(Uri.parse("companion-local://stop/$id")).putExtra("run", id)
            val stopIntent = PendingIntent.getService(this, 1, stopRequest, PendingIntent.FLAG_IMMUTABLE)
            val notification = Notification.Builder(this, "projection_qa")
                .setSmallIcon(android.R.drawable.ic_menu_view).setContentTitle("Локальная проверка экрана")
                .setContentText("Без передачи · максимум 60 секунд").setOngoing(true)
                .addAction(Notification.Action.Builder(null, "Завершить", stopIntent).build()).build()
            startForeground(27, notification, ServiceInfo.FOREGROUND_SERVICE_TYPE_MEDIA_PROJECTION)
            val filter = IntentFilter(Intent.ACTION_SCREEN_OFF)
            if (Build.VERSION.SDK_INT >= 33) registerReceiver(screenReceiver, filter, Context.RECEIVER_NOT_EXPORTED)
            else registerReceiver(screenReceiver, filter)
            screenReceiverRegistered = true
            if (checkNotNull(getSystemService(KeyguardManager::class.java)).isKeyguardLocked) {
                finish(ProjectionRun.EndReason.SCREEN_OFF); return START_NOT_STICKY
            }
            val mp = checkNotNull(getSystemService(MediaProjectionManager::class.java)).getMediaProjection(Activity.RESULT_OK, data)
                ?: error("No projection")
            projection = mp
            mp.registerCallback(callback, handler)
            // Small fixed sink; only count arrival, immediately release each buffer.
            val dm = resources.displayMetrics
            val scale = minOf(1.0, 320.0 / maxOf(dm.widthPixels, dm.heightPixels).coerceAtLeast(1))
            val width = (dm.widthPixels * scale).toInt().coerceAtLeast(1)
            val height = (dm.heightPixels * scale).toInt().coerceAtLeast(1)
            val sink = ImageReader.newInstance(width, height, PixelFormat.RGBA_8888, 2)
            reader = sink
            sink.setOnImageAvailableListener({ source ->
                val image = try { source.acquireLatestImage() } catch (_: IllegalStateException) { null }
                if (image != null) { image.close(); LocalProjection.run.frame(id) }
            }, handler)
            display = mp.createVirtualDisplay("Local QA frame count", width, height, dm.densityDpi,
                DisplayManager.VIRTUAL_DISPLAY_FLAG_AUTO_MIRROR, sink.surface, null, handler)
                ?: error("No virtual display")
            if (!LocalProjection.run.started(id)) { finish(ProjectionRun.EndReason.ERROR); return START_NOT_STICKY }
            LocalProjection.startedAt = SystemClock.elapsedRealtime()
            handler.postDelayed(timeout, 60_000)
        } catch (_: RuntimeException) { finish(ProjectionRun.EndReason.ERROR) }
        return START_NOT_STICKY
    }
    private fun finish(reason: ProjectionRun.EndReason) { cleanup(reason); stopSelf() }
    private fun cleanup(reason: ProjectionRun.EndReason) {
        handler.removeCallbacks(timeout)
        token?.let { LocalProjection.run.stop(it, reason) }; token = null
        if (screenReceiverRegistered) {
            screenReceiverRegistered = false
            runCatching { unregisterReceiver(screenReceiver) }
        }
        val mp = projection; projection = null
        runCatching { mp?.unregisterCallback(callback) }
        runCatching { reader?.setOnImageAvailableListener(null, null) }
        runCatching { display?.release() }; display = null
        runCatching { reader?.close() }; reader = null
        runCatching { mp?.stop() }
        stopForeground(STOP_FOREGROUND_REMOVE)
    }
    override fun onDestroy() { cleanup(ProjectionRun.EndReason.EXIT); super.onDestroy() }
}
