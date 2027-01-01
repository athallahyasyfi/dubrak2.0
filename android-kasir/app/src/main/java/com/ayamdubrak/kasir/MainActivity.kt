package com.ayamdubrak.kasir

import android.Manifest
import android.annotation.SuppressLint
import android.content.Context
import android.content.Intent
import android.content.pm.PackageManager
import android.graphics.Color
import android.net.Uri
import android.os.Build
import android.os.Bundle
import android.os.Handler
import android.os.Looper
import android.os.PowerManager
import android.provider.Settings
import android.util.TypedValue
import android.view.Gravity
import android.view.View
import android.webkit.CookieManager
import android.webkit.JavascriptInterface
import android.webkit.WebChromeClient
import android.webkit.WebResourceRequest
import android.webkit.WebView
import android.webkit.WebViewClient
import android.widget.Button
import android.widget.LinearLayout
import android.widget.Toast
import androidx.appcompat.app.AlertDialog
import androidx.appcompat.app.AppCompatActivity
import androidx.core.app.ActivityCompat
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.util.concurrent.Executors

class MainActivity : AppCompatActivity() {

    private lateinit var webView: WebView
    private lateinit var printerBtn: Button
    private lateinit var autoPrintBtn: Button
    private lateinit var batteryBtn: Button

    private val printExecutor = Executors.newSingleThreadExecutor()
    private val mainHandler = Handler(Looper.getMainLooper())
    private var serviceStarted = false

    private val cookieSyncRunnable = object : Runnable {
        override fun run() {
            syncCookieAndStartService()
            mainHandler.postDelayed(this, 3000)
        }
    }

    @SuppressLint("SetJavaScriptEnabled")
    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)

        val root = LinearLayout(this).apply {
            orientation = LinearLayout.VERTICAL
            setBackgroundColor(Color.parseColor("#1C1917"))
        }

        // Native top control bar (Printer Classic + Auto-Print + Battery Bypass + Reload)
        val topBar = LinearLayout(this).apply {
            orientation = LinearLayout.HORIZONTAL
            gravity = Gravity.CENTER_VERTICAL
            setBackgroundColor(Color.parseColor("#1C1917"))
            val padH = dp(10)
            val padV = dp(6)
            setPadding(padH, padV, padH, padV)
        }

        printerBtn = makeBarButton("#D9381E") { showPrinterPickerDialog() }
        autoPrintBtn = makeBarButton("#292524") { toggleAutoPrint() }
        batteryBtn = makeBarButton("#B45309") { requestIgnoreBatteryOptimization() }
        val reloadBtn = makeBarButton("#292524") { webView.reload() }.apply {
            text = "↻"
        }

        topBar.addView(printerBtn, LinearLayout.LayoutParams(0, LinearLayout.LayoutParams.WRAP_CONTENT, 1f).apply {
            marginEnd = dp(6)
        })
        topBar.addView(autoPrintBtn, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            marginEnd = dp(6)
        })
        topBar.addView(batteryBtn, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT).apply {
            marginEnd = dp(6)
        })
        topBar.addView(reloadBtn, LinearLayout.LayoutParams(LinearLayout.LayoutParams.WRAP_CONTENT, LinearLayout.LayoutParams.WRAP_CONTENT))

        webView = WebView(this).apply {
            settings.javaScriptEnabled = true
            settings.domStorageEnabled = true
            settings.databaseEnabled = true
            settings.setSupportMultipleWindows(false)
            CookieManager.getInstance().setAcceptCookie(true)
            CookieManager.getInstance().setAcceptThirdPartyCookies(this, true)
            addJavascriptInterface(KasirJsBridge(), "AndroidKasir")
            webChromeClient = WebChromeClient()
            webViewClient = object : WebViewClient() {
                override fun shouldOverrideUrlLoading(view: WebView?, request: WebResourceRequest?): Boolean {
                    val uri = request?.url ?: return false
                    val urlStr = uri.toString()
                    if (urlStr.startsWith("https://wa.me/") ||
                        urlStr.startsWith("https://api.whatsapp.com/") ||
                        urlStr.startsWith("whatsapp://") ||
                        urlStr.startsWith("tel:")
                    ) {
                        return try {
                            startActivity(Intent(Intent.ACTION_VIEW, uri))
                            true
                        } catch (_: Exception) {
                            Toast.makeText(this@MainActivity, "Aplikasi WhatsApp tidak ditemukan.", Toast.LENGTH_SHORT).show()
                            true
                        }
                    }
                    return false
                }

                override fun onPageFinished(view: WebView?, url: String?) {
                    super.onPageFinished(view, url)
                    syncCookieAndStartService()
                }
            }
        }

        root.addView(topBar, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, LinearLayout.LayoutParams.WRAP_CONTENT))
        root.addView(webView, LinearLayout.LayoutParams(LinearLayout.LayoutParams.MATCH_PARENT, 0, 1f))
        setContentView(root)

        refreshTopBarState()
        requestRequiredPermissions()

        webView.loadUrl("${BuildConfig.KASIR_BASE_URL}/kasir")
    }

    override fun onResume() {
        super.onResume()
        refreshTopBarState()
        mainHandler.post(cookieSyncRunnable)
    }

    override fun onPause() {
        super.onPause()
        mainHandler.removeCallbacks(cookieSyncRunnable)
    }

    override fun onDestroy() {
        printExecutor.shutdown()
        super.onDestroy()
    }

    @Deprecated("Deprecated in Java")
    override fun onBackPressed() {
        if (webView.canGoBack()) {
            webView.goBack()
        } else {
            super.onBackPressed()
        }
    }

    private fun dp(value: Int): Int {
        return TypedValue.applyDimension(
            TypedValue.COMPLEX_UNIT_DIP,
            value.toFloat(),
            resources.displayMetrics
        ).toInt()
    }

    private fun makeBarButton(bgHex: String, onClick: () -> Unit): Button {
        return Button(this).apply {
            setBackgroundColor(Color.parseColor(bgHex))
            setTextColor(Color.WHITE)
            setTextSize(TypedValue.COMPLEX_UNIT_SP, 12f)
            isAllCaps = false
            minHeight = dp(36)
            minimumHeight = dp(36)
            setPadding(dp(10), dp(4), dp(10), dp(4))
            setOnClickListener { onClick() }
        }
    }

    private fun refreshTopBarState() {
        val prefs = getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE)
        val printerName = prefs.getString(OrderMonitorService.KEY_PRINTER_NAME, "") ?: ""
        val autoPrint = prefs.getBoolean(OrderMonitorService.KEY_AUTO_PRINT, true)

        printerBtn.text = if (printerName.isNotBlank()) "🖨 $printerName" else "🖨 Pilih Printer"
        autoPrintBtn.text = if (autoPrint) "Auto: ON" else "Auto: OFF"
        autoPrintBtn.setBackgroundColor(
            Color.parseColor(if (autoPrint) "#059669" else "#57534E")
        )

        val pm = getSystemService(Context.POWER_SERVICE) as PowerManager
        val ignoringBattery = pm.isIgnoringBatteryOptimizations(packageName)
        batteryBtn.text = "Izinkan Bg"
        batteryBtn.visibility = if (ignoringBattery) View.GONE else View.VISIBLE
    }

    private fun toggleAutoPrint() {
        val prefs = getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE)
        val next = !prefs.getBoolean(OrderMonitorService.KEY_AUTO_PRINT, true)
        prefs.edit().putBoolean(OrderMonitorService.KEY_AUTO_PRINT, next).apply()
        refreshTopBarState()
        Toast.makeText(
            this,
            if (next) "Auto-Print di background AKTIF" else "Auto-Print di background NONAKTIF",
            Toast.LENGTH_SHORT
        ).show()
    }

    private fun requestRequiredPermissions() {
        val needed = mutableListOf<String>()
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_CONNECT) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.BLUETOOTH_CONNECT)
            }
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.BLUETOOTH_SCAN) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.BLUETOOTH_SCAN)
            }
        }
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.TIRAMISU) {
            if (ContextCompat.checkSelfPermission(this, Manifest.permission.POST_NOTIFICATIONS) != PackageManager.PERMISSION_GRANTED) {
                needed.add(Manifest.permission.POST_NOTIFICATIONS)
            }
        }
        if (needed.isNotEmpty()) {
            ActivityCompat.requestPermissions(this, needed.toTypedArray(), 101)
        }
    }

    @SuppressLint("BatteryLife")
    private fun requestIgnoreBatteryOptimization() {
        try {
            val intent = Intent(Settings.ACTION_REQUEST_IGNORE_BATTERY_OPTIMIZATIONS).apply {
                data = Uri.parse("package:$packageName")
            }
            startActivity(intent)
        } catch (_: Exception) {
            startActivity(Intent(Settings.ACTION_IGNORE_BATTERY_OPTIMIZATION_SETTINGS))
        }
    }

    private fun showPrinterPickerDialog() {
        if (!EscPosPrinter.hasBluetoothPermission(this)) {
            requestRequiredPermissions()
            Toast.makeText(this, "Izinkan akses Bluetooth terlebih dahulu.", Toast.LENGTH_SHORT).show()
            return
        }

        val devices = EscPosPrinter.getPairedDevices(this)
        val prefs = getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE)
        val currentMac = prefs.getString(OrderMonitorService.KEY_PRINTER_MAC, "") ?: ""

        if (devices.isEmpty()) {
            AlertDialog.Builder(this)
                .setTitle("Belum Ada Printer Ter-pair")
                .setMessage("Pasangkan (Pair) printer thermal 58mm terlebih dahulu lewat menu Bluetooth di Pengaturan Android, lalu kembali ke sini.")
                .setPositiveButton("Buka Setelan Bluetooth") { _, _ ->
                    startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
                }
                .setNegativeButton("Tutup", null)
                .show()
            return
        }

        val labels = devices.map { dev ->
            val mark = if (dev.address == currentMac) " ✓" else ""
            "${dev.name ?: "Bluetooth Device"} (${dev.address})$mark"
        }.toTypedArray()

        val builder = AlertDialog.Builder(this)
            .setTitle("Pilih Printer Thermal 58mm")
            .setItems(labels) { _, which ->
                val chosen = devices[which]
                prefs.edit()
                    .putString(OrderMonitorService.KEY_PRINTER_MAC, chosen.address)
                    .putString(OrderMonitorService.KEY_PRINTER_NAME, chosen.name ?: "Printer 58mm")
                    .apply()
                refreshTopBarState()
                Toast.makeText(this, "Printer dipilih: ${chosen.name}", Toast.LENGTH_SHORT).show()
            }
            .setNeutralButton("Setelan BT") { _, _ ->
                startActivity(Intent(Settings.ACTION_BLUETOOTH_SETTINGS))
            }
            .setNegativeButton("Tutup", null)

        if (currentMac.isNotBlank()) {
            builder.setPositiveButton("Test Print") { _, _ ->
                printExecutor.execute {
                    val res = EscPosPrinter.printTest(this, currentMac)
                    runOnUiThread {
                        val msg = if (res.isSuccess) "Test print berhasil!" else "Gagal cetak: ${res.exceptionOrNull()?.message}"
                        Toast.makeText(this, msg, Toast.LENGTH_LONG).show()
                    }
                }
            }
        }

        builder.show()
    }

    private fun syncCookieAndStartService() {
        val cookie = try {
            CookieManager.getInstance().getCookie(BuildConfig.KASIR_BASE_URL)
        } catch (_: Exception) {
            null
        } ?: return

        val prefs = getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE)
        if (cookie.contains("dubrak_staff_session=")) {
            prefs.edit().putString(OrderMonitorService.KEY_COOKIE, cookie).apply()
            if (!serviceStarted) {
                serviceStarted = true
                try {
                    ContextCompat.startForegroundService(
                        this,
                        Intent(this, OrderMonitorService::class.java)
                    )
                } catch (_: Exception) {
                    serviceStarted = false
                }
            }
        } else {
            prefs.edit().remove(OrderMonitorService.KEY_COOKIE).apply()
        }
    }

    inner class KasirJsBridge {
        @JavascriptInterface
        fun isNativeApp(): Boolean = true

        @JavascriptInterface
        fun printOrder(orderJson: String) {
            val prefs = getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE)
            val mac = prefs.getString(OrderMonitorService.KEY_PRINTER_MAC, "") ?: ""
            if (mac.isBlank()) {
                runOnUiThread {
                    Toast.makeText(this@MainActivity, "Pilih printer Bluetooth di bar atas dulu.", Toast.LENGTH_LONG).show()
                    showPrinterPickerDialog()
                }
                return
            }
            printExecutor.execute {
                val result = try {
                    EscPosPrinter.printOrder(this@MainActivity, mac, JSONObject(orderJson))
                } catch (e: Exception) {
                    Result.failure(e)
                }
                runOnUiThread {
                    if (result.isFailure && !isFinishing && !isDestroyed) {
                        val errMsg = result.exceptionOrNull()?.message ?: "Cek koneksi Bluetooth printer"
                        AlertDialog.Builder(this@MainActivity)
                            .setTitle("Gagal Cetak Struk")
                            .setMessage("Printer sedang dipakai aplikasi lain (misal Shopee) atau koneksi Bluetooth terputus.\n\nDetail: $errMsg")
                            .setPositiveButton("Coba Cetak Lagi") { _, _ ->
                                printOrder(orderJson)
                            }
                            .setNegativeButton("Tutup", null)
                            .show()
                    }
                }
            }
        }
    }
}
