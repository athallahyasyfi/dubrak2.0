package com.ayamdubrak.kasir

import android.app.Notification
import android.app.NotificationChannel
import android.app.NotificationManager
import android.app.PendingIntent
import android.app.Service
import android.content.Context
import android.content.Intent
import android.content.pm.ServiceInfo
import android.media.AudioAttributes
import android.media.RingtoneManager
import android.os.Build
import android.os.IBinder
import android.os.PowerManager
import android.os.VibrationEffect
import android.os.Vibrator
import android.webkit.CookieManager
import androidx.core.app.NotificationCompat
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.text.NumberFormat
import java.time.ZoneId
import java.time.ZonedDateTime
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.concurrent.Executors
import java.util.concurrent.ScheduledExecutorService
import java.util.concurrent.TimeUnit

class OrderMonitorService : Service() {

    companion object {
        const val PREFS_NAME = "dubrak_kasir_prefs"
        const val KEY_COOKIE = "session_cookie"
        const val KEY_PRINTER_MAC = "printer_mac"
        const val KEY_PRINTER_NAME = "printer_name"
        const val KEY_AUTO_PRINT = "auto_print"

        private const val CHANNEL_SERVICE = "dubrak_kasir_service"
        private const val CHANNEL_ORDER_ALARM = "dubrak_order_alarm_v1"
        private const val FOREGROUND_ID = 1001
    }

    private var scheduler: ScheduledExecutorService? = null
    private val wibZone = ZoneId.of("Asia/Jakarta")
    private val dateFmt = DateTimeFormatter.ofPattern("yyyy-MM-dd")

    override fun onCreate() {
        super.onCreate()
        createNotificationChannels()
    }

    override fun onStartCommand(intent: Intent?, flags: Int, startId: Int): Int {
        val notif = buildServiceNotification("Memantau pesanan masuk secara otomatis")
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.Q) {
            startForeground(FOREGROUND_ID, notif, ServiceInfo.FOREGROUND_SERVICE_TYPE_DATA_SYNC)
        } else {
            startForeground(FOREGROUND_ID, notif)
        }

        if (scheduler == null || scheduler?.isShutdown == true) {
            scheduler = Executors.newSingleThreadScheduledExecutor()
            scheduler?.scheduleWithFixedDelay(
                { pollOrdersSafely() },
                1,
                5,
                TimeUnit.SECONDS
            )
        }
        return START_STICKY
    }

    override fun onDestroy() {
        scheduler?.shutdownNow()
        scheduler = null
        super.onDestroy()
    }

    override fun onBind(intent: Intent?): IBinder? = null

    private fun createNotificationChannels() {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager

        val serviceChannel = NotificationChannel(
            CHANNEL_SERVICE,
            "Layanan Kasir Aktif",
            NotificationManager.IMPORTANCE_LOW
        ).apply {
            description = "Menjaga pemantauan pesanan & auto-print tetap berjalan di belakang layar."
            setShowBadge(false)
        }
        nm.createNotificationChannel(serviceChannel)

        val alarmSound = RingtoneManager.getDefaultUri(RingtoneManager.TYPE_NOTIFICATION)
        val audioAttrs = AudioAttributes.Builder()
            .setUsage(AudioAttributes.USAGE_NOTIFICATION_RINGTONE)
            .setContentType(AudioAttributes.CONTENT_TYPE_SONIFICATION)
            .build()

        val orderChannel = NotificationChannel(
            CHANNEL_ORDER_ALARM,
            "Pesanan Baru Masuk",
            NotificationManager.IMPORTANCE_HIGH
        ).apply {
            description = "Notifikasi & suara keras saat pesanan Ayam Dubrak masuk."
            enableVibration(true)
            vibrationPattern = longArrayOf(0, 400, 150, 400, 150, 600)
            setSound(alarmSound, audioAttrs)
            lockscreenVisibility = Notification.VISIBILITY_PUBLIC
        }
        nm.createNotificationChannel(orderChannel)
    }

    private fun buildServiceNotification(statusText: String): Notification {
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            0,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )
        return NotificationCompat.Builder(this, CHANNEL_SERVICE)
            .setSmallIcon(R.drawable.ic_notif)
            .setContentTitle("Kasir Ayam Dubrak Aktif")
            .setContentText(statusText)
            .setOngoing(true)
            .setContentIntent(pi)
            .build()
    }

    private fun getActiveCookie(): String {
        val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
        val webCookie = try {
            CookieManager.getInstance().getCookie(BuildConfig.KASIR_BASE_URL)
        } catch (_: Exception) {
            null
        }
        if (!webCookie.isNullOrBlank() && webCookie.contains("dubrak_staff_session=")) {
            prefs.edit().putString(KEY_COOKIE, webCookie).apply()
            return webCookie
        }
        return prefs.getString(KEY_COOKIE, "") ?: ""
    }

    private fun pollOrdersSafely() {
        val cookie = getActiveCookie()
        if (!cookie.contains("dubrak_staff_session=")) return

        val today = ZonedDateTime.now(wibZone).format(dateFmt)
        val url = URL("${BuildConfig.KASIR_BASE_URL}/api/orders?date=$today")
        var conn: HttpURLConnection? = null
        try {
            conn = (url.openConnection() as HttpURLConnection).apply {
                requestMethod = "GET"
                connectTimeout = 8000
                readTimeout = 8000
                setRequestProperty("Cookie", cookie)
                setRequestProperty("Accept", "application/json")
            }

            if (conn.responseCode != 200) return

            val body = conn.inputStream.bufferedReader().use { it.readText() }
            val json = JSONObject(body)
            val orders = json.optJSONArray("orders") ?: return

            val prefs = getSharedPreferences(PREFS_NAME, Context.MODE_PRIVATE)
            val seenKey = "seen_ids_$today"
            val initializedKey = "seen_init_$today"
            val isFirstInitToday = !prefs.getBoolean(initializedKey, false)
            val seenSet = (prefs.getStringSet(seenKey, emptySet()) ?: emptySet()).toMutableSet()

            if (isFirstInitToday) {
                for (i in 0 until orders.length()) {
                    val o = orders.optJSONObject(i) ?: continue
                    val id = o.optString("id", "")
                    if (id.isNotBlank()) seenSet.add(id)
                }
                val editor = prefs.edit()
                for (key in prefs.all.keys) {
                    if ((key.startsWith("seen_ids_") || key.startsWith("seen_init_")) &&
                        key != seenKey && key != initializedKey
                    ) {
                        editor.remove(key)
                    }
                }
                editor
                    .putStringSet(seenKey, seenSet)
                    .putBoolean(initializedKey, true)
                    .apply()
                return
            }

            val newPendingOrders = mutableListOf<JSONObject>()
            var changed = false
            for (i in 0 until orders.length()) {
                val o = orders.optJSONObject(i) ?: continue
                val id = o.optString("id", "")
                if (id.isBlank() || seenSet.contains(id)) continue

                seenSet.add(id)
                changed = true
                if (o.optString("status", "") == "MENUNGGU_BAYAR") {
                    newPendingOrders.add(o)
                }
            }

            if (changed) {
                prefs.edit().putStringSet(seenKey, seenSet).apply()
            }

            if (newPendingOrders.isEmpty()) return

            wakeTabletScreen()
            vibrateStrong()

            val autoPrint = prefs.getBoolean(KEY_AUTO_PRINT, true)
            val printerMac = prefs.getString(KEY_PRINTER_MAC, "") ?: ""

            for (order in newPendingOrders) {
                showOrderNotification(order)
                if (autoPrint && printerMac.isNotBlank()) {
                    val printRes = EscPosPrinter.printOrder(this, printerMac, order)
                    if (printRes.isFailure) {
                        showPrintErrorNotification(
                            order.optString("id", ""),
                            order.optString("queue_code", "#DB"),
                            printRes.exceptionOrNull()?.message ?: "Cek koneksi printer Bluetooth"
                        )
                    }
                }
            }
        } catch (_: Exception) {
            // Abaikan error jaringan sementara; poll berikutnya akan mencoba lagi
        } finally {
            conn?.disconnect()
        }
    }

    @Suppress("DEPRECATION")
    private fun wakeTabletScreen() {
        try {
            val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
            val wl = pm.newWakeLock(
                PowerManager.FULL_WAKE_LOCK or
                    PowerManager.ACQUIRE_CAUSES_WAKEUP or
                    PowerManager.ON_AFTER_RELEASE,
                "DubrakKasir::OrderWakeLock"
            )
            wl.acquire(6000L)
        } catch (_: Exception) {
        }
    }

    @Suppress("DEPRECATION")
    private fun vibrateStrong() {
        try {
            val vibrator = getSystemService(Context.VIBRATOR_SERVICE) as? Vibrator ?: return
            val pattern = longArrayOf(0, 400, 150, 400, 150, 600)
            vibrator.vibrate(VibrationEffect.createWaveform(pattern, -1))
        } catch (_: Exception) {
        }
    }

    private fun showOrderNotification(order: JSONObject) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val queueCode = order.optString("queue_code", "#DB")
        val notifId = order.optString("id", queueCode).hashCode()
        val name = order.optString("customer_name", "Pelanggan")
        val total = order.optLong("total_amount", 0L)
        val totalFmt = NumberFormat.getInstance(Locale("id", "ID")).format(total)

        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(this, CHANNEL_ORDER_ALARM)
            .setSmallIcon(R.drawable.ic_notif)
            .setContentTitle("Pesanan Masuk $queueCode")
            .setContentText("$name — Rp $totalFmt")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()

        nm.notify(notifId, notif)
    }

    private fun showPrintErrorNotification(orderId: String, queueCode: String, reason: String) {
        val nm = getSystemService(Context.NOTIFICATION_SERVICE) as NotificationManager
        val notifId = "err_${orderId.ifBlank { queueCode }}".hashCode()
        val openIntent = Intent(this, MainActivity::class.java).apply {
            flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_SINGLE_TOP or Intent.FLAG_ACTIVITY_CLEAR_TOP
        }
        val pi = PendingIntent.getActivity(
            this,
            notifId,
            openIntent,
            PendingIntent.FLAG_UPDATE_CURRENT or PendingIntent.FLAG_IMMUTABLE
        )

        val notif = NotificationCompat.Builder(this, CHANNEL_ORDER_ALARM)
            .setSmallIcon(R.drawable.ic_notif)
            .setContentTitle("Gagal Cetak Otomatis $queueCode")
            .setContentText("$reason — silakan cetak manual di layar kasir.")
            .setPriority(NotificationCompat.PRIORITY_MAX)
            .setCategory(NotificationCompat.CATEGORY_ALARM)
            .setVisibility(NotificationCompat.VISIBILITY_PUBLIC)
            .setAutoCancel(true)
            .setContentIntent(pi)
            .build()

        nm.notify(notifId, notif)
    }
}
