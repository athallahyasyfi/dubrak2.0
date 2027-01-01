package com.ayamdubrak.kasir

import android.Manifest
import android.bluetooth.BluetoothAdapter
import android.bluetooth.BluetoothDevice
import android.bluetooth.BluetoothManager
import android.bluetooth.BluetoothSocket
import android.content.Context
import android.content.pm.PackageManager
import android.os.Build
import androidx.core.content.ContextCompat
import org.json.JSONObject
import java.io.ByteArrayOutputStream
import java.text.NumberFormat
import java.time.OffsetDateTime
import java.time.ZoneId
import java.time.format.DateTimeFormatter
import java.util.Locale
import java.util.UUID

object EscPosPrinter {
    private val SPP_UUID: UUID = UUID.fromString("00001101-0000-1000-8000-00805F9B34FB")
    private val PRINT_LOCK = Any()
    private val WIB_ZONE: ZoneId = ZoneId.of("Asia/Jakarta")
    private val DATE_FMT: DateTimeFormatter = DateTimeFormatter.ofPattern("dd/MM/yyyy HH:mm")

    fun hasBluetoothPermission(context: Context): Boolean {
        if (Build.VERSION.SDK_INT >= Build.VERSION_CODES.S) {
            return ContextCompat.checkSelfPermission(
                context,
                Manifest.permission.BLUETOOTH_CONNECT
            ) == PackageManager.PERMISSION_GRANTED
        }
        return true
    }

    fun getPairedDevices(context: Context): List<BluetoothDevice> {
        if (!hasBluetoothPermission(context)) return emptyList()
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter: BluetoothAdapter = manager?.adapter ?: return emptyList()
        return try {
            adapter.bondedDevices?.toList()?.sortedBy { it.name ?: it.address } ?: emptyList()
        } catch (_: SecurityException) {
            emptyList()
        }
    }

    fun printOrder(context: Context, macAddress: String, order: JSONObject): Result<Unit> {
        val bytes = buildReceiptBytes(order)
        return sendRawBytes(context, macAddress, bytes)
    }

    fun printTest(context: Context, macAddress: String): Result<Unit> {
        val out = ByteArrayOutputStream()
        val esc = 0x1B
        out.write(byteArrayOf(esc.toByte(), 0x40)) // Reset
        out.write(byteArrayOf(esc.toByte(), 0x61, 0x01)) // Center
        out.write(byteArrayOf(esc.toByte(), 0x45, 0x01)) // Bold on
        out.write("AYAM DUBRAK!\n".toByteArray(Charsets.UTF_8))
        out.write(byteArrayOf(esc.toByte(), 0x45, 0x00)) // Bold off
        out.write("Test Printer Bluetooth OK\n".toByteArray(Charsets.UTF_8))
        out.write("Kasir Android Siap Auto-Print\n".toByteArray(Charsets.UTF_8))
        out.write(byteArrayOf(0x0A, 0x0A, 0x0A, 0x0A))
        return sendRawBytes(context, macAddress, out.toByteArray())
    }

    private fun sendRawBytes(context: Context, macAddress: String, data: ByteArray): Result<Unit> {
        if (!hasBluetoothPermission(context)) {
            return Result.failure(IllegalStateException("Izin Bluetooth belum diberikan."))
        }
        val manager = context.getSystemService(Context.BLUETOOTH_SERVICE) as? BluetoothManager
        val adapter = manager?.adapter
            ?: return Result.failure(IllegalStateException("Perangkat tidak mendukung Bluetooth."))
        if (!adapter.isEnabled) {
            return Result.failure(IllegalStateException("Bluetooth tablet sedang mati."))
        }

        synchronized(PRINT_LOCK) {
            val maxAttempts = 4
            var lastError: Exception? = null
            var hadPartialWrite = false

            for (attempt in 1..maxAttempts) {
                var socket: BluetoothSocket? = null
                var wroteAny = false
                try {
                    val device = adapter.getRemoteDevice(macAddress)
                    socket = device.createRfcommSocketToServiceRecord(SPP_UUID)
                    socket.connect()
                    val stream = socket.outputStream
                    // Jika percobaan sebelumnya putus di tengah jalan, beri jarak + reset agar struk ulang utuh & jelas
                    val payload = if (hadPartialWrite) {
                        byteArrayOf(0x0A, 0x0A, 0x1B, 0x40) + data
                    } else {
                        data
                    }
                    // Kirim bertahap (chunk 64 byte + jeda 40ms) agar buffer kecil printer 58mm tidak overflow/terpotong
                    val chunkSize = 64
                    var offset = 0
                    while (offset < payload.size) {
                        val end = minOf(offset + chunkSize, payload.size)
                        stream.write(payload, offset, end - offset)
                        wroteAny = true
                        stream.flush()
                        offset = end
                        Thread.sleep(40)
                    }
                    // Tunggu buffer Bluetooth & head printer selesai mencetak sebelum menutup socket
                    val drainWaitMs = (payload.size * 3L).coerceIn(1500L, 5000L)
                    Thread.sleep(drainWaitMs)
                    return Result.success(Unit)
                } catch (e: Exception) {
                    lastError = e
                    if (wroteAny) hadPartialWrite = true
                } finally {
                    try {
                        socket?.close()
                    } catch (_: Exception) {
                    }
                }
                // Tunggu 2,5 detik sebelum coba lagi jika printer sedang dipakai aplikasi lain (misal Shopee)
                if (attempt < maxAttempts) {
                    try {
                        Thread.sleep(2500L)
                    } catch (_: InterruptedException) {
                        break
                    }
                }
            }
            return Result.failure(lastError ?: IllegalStateException("Printer sedang sibuk atau terputus."))
        }
    }

    private fun formatLine(left: String, right: String, maxWidth: Int = 32): String {
        val cleanLeft = left.trim()
        val cleanRight = right.trim()
        val spaceNeeded = maxWidth - cleanLeft.length - cleanRight.length
        if (spaceNeeded <= 0) {
            val pad = " ".repeat(maxOf(0, maxWidth - cleanRight.length))
            return "$cleanLeft\n$pad$cleanRight"
        }
        return cleanLeft + " ".repeat(spaceNeeded) + cleanRight
    }

    private fun formatRupiah(num: Long): String {
        val nf = NumberFormat.getInstance(Locale("id", "ID"))
        nf.maximumFractionDigits = 0
        return nf.format(num)
    }

    private fun formatOrderDate(rawIso: String): String {
        return try {
            OffsetDateTime.parse(rawIso).atZoneSameInstant(WIB_ZONE).format(DATE_FMT)
        } catch (_: Exception) {
            java.time.ZonedDateTime.now(WIB_ZONE).format(DATE_FMT)
        }
    }

    fun buildReceiptBytes(order: JSONObject): ByteArray {
        val out = ByteArrayOutputStream()
        val esc = 0x1B.toByte()

        fun writeText(text: String) {
            // Pastikan hanya karakter ASCII tercetak agar karakter non-ASCII tidak memicu byte kontrol ESC/POS
            val asciiSafe = text.replace(Regex("[^\\x20-\\x7E\\n]"), " ")
            out.write(asciiSafe.toByteArray(Charsets.US_ASCII))
        }

        // Baris baru + Reset printer agar tidak terbawa format/sisa buffer aplikasi lain (misal Shopee)
        out.write(byteArrayOf(0x0A, esc, 0x40))

        // Header Center
        out.write(byteArrayOf(esc, 0x61, 0x01)) // Align center
        out.write(byteArrayOf(esc, 0x45, 0x01)) // Bold on
        out.write(byteArrayOf(esc, 0x21, 0x10)) // Double height
        writeText("AYAM DUBRAK!\n")
        out.write(byteArrayOf(esc, 0x21, 0x00)) // Normal
        out.write(byteArrayOf(esc, 0x45, 0x00)) // Bold off
        writeText("Perumahan Bukit Alam Permai No.1 D4\nLangkapura, Kota Bandar Lampung\n")
        writeText("=".repeat(32) + "\n")

        // Big Queue Code
        val queueCode = order.optString("queue_code", "#DB-000")
        out.write(byteArrayOf(esc, 0x45, 0x01))
        out.write(byteArrayOf(esc, 0x21, 0x30)) // Double height & width
        writeText(" $queueCode \n")
        out.write(byteArrayOf(esc, 0x21, 0x00))
        out.write(byteArrayOf(esc, 0x45, 0x00))

        // Align Left - Order Info
        out.write(byteArrayOf(esc, 0x61, 0x00))
        writeText(formatLine("No. Pesanan", queueCode) + "\n")

        val tableNumber = order.optString("table_number", "")
        if (tableNumber.isNotBlank() && tableNumber != "null") {
            writeText(formatLine("Nomor Meja", "Meja $tableNumber") + "\n")
        }

        val createdAt = order.optString("created_at", "")
        writeText(formatLine("Waktu Order", formatOrderDate(createdAt)) + "\n")

        val isAsap = order.optBoolean("is_asap", true)
        val scheduledTime = order.optString("pickup_scheduled_time", "")
        val timeLabel = if (isAsap || scheduledTime.isBlank() || scheduledTime == "null") {
            "Sekarang (Langsung)"
        } else {
            "Jam $scheduledTime"
        }
        writeText(formatLine("Jam Pickup", timeLabel) + "\n")

        val customerName = order.optString("customer_name", "-")
        val customerPhone = order.optString("customer_phone", "-")
        writeText(formatLine("Pelanggan", "$customerName ($customerPhone)") + "\n")
        writeText("-".repeat(32) + "\n")

        // Items
        val items = order.optJSONArray("items")
        if (items != null && items.length() > 0) {
            var totalQty = 0
            for (i in 0 until items.length()) {
                totalQty += items.optJSONObject(i)?.optInt("quantity", 1) ?: 0
            }
            out.write(byteArrayOf(esc, 0x45, 0x01))
            writeText("TOTAL: ${items.length()} MENU ($totalQty PORSI)\n")
            out.write(byteArrayOf(esc, 0x45, 0x00))
            writeText("-".repeat(32) + "\n")

            for (i in 0 until items.length()) {
                val item = items.optJSONObject(i) ?: continue
                val qty = item.optInt("quantity", 1)
                val name = item.optString("item_name", "Menu")
                val subtotal = item.optLong("subtotal", 0L)
                writeText(formatLine("${qty}x $name", formatRupiah(subtotal)) + "\n")

                val mods = item.optJSONArray("modifiers")
                if (mods != null) {
                    for (j in 0 until mods.length()) {
                        val mod = mods.optJSONObject(j) ?: continue
                        val modQty = mod.optInt("quantity", 1)
                        val modQtyPrefix = if (modQty > 1) "${modQty}x " else ""
                        val modName = mod.optString("option_name", "")
                        val modPriceTotal = mod.optLong("price", 0L) * modQty
                        val modPriceStr = if (modPriceTotal > 0L) "+${formatRupiah(modPriceTotal)}" else ""
                        writeText(formatLine("   - $modQtyPrefix$modName", modPriceStr) + "\n")
                    }
                }

                val itemNotes = item.optString("notes", "")
                if (itemNotes.isNotBlank() && itemNotes != "null") {
                    writeText("   * Catatan: $itemNotes\n")
                }
            }
        }

        writeText("-".repeat(32) + "\n")

        // Total & Payment (tanpa baris Status)
        val totalAmount = order.optLong("total_amount", 0L)
        val paymentMethod = order.optString("payment_method", "CASH").ifBlank { "CASH" }
        out.write(byteArrayOf(esc, 0x45, 0x01))
        writeText(formatLine("Total Bayar", "Rp ${formatRupiah(totalAmount)}") + "\n")
        writeText(formatLine("Metode Bayar", paymentMethod) + "\n")
        out.write(byteArrayOf(esc, 0x45, 0x00))

        val orderNotes = order.optString("notes", "")
        if (orderNotes.isNotBlank() && orderNotes != "null") {
            writeText("Catatan: $orderNotes\n")
        }

        writeText("=".repeat(32) + "\n")

        // Footer
        out.write(byteArrayOf(esc, 0x61, 0x01))
        writeText("Terima kasih sudah memesan!\n")
        writeText("Mohon tunggu nomor pesanan\n")
        writeText("dipanggil kasir.\n")
        out.write(byteArrayOf(0x0A, 0x0A, 0x0A, 0x0A, 0x0A))

        return out.toByteArray()
    }
}
