package com.ayamdubrak.kasir

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import androidx.core.content.ContextCompat

class BootReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        if (intent.action != Intent.ACTION_BOOT_COMPLETED) return
        val prefs = context.getSharedPreferences(OrderMonitorService.PREFS_NAME, Context.MODE_PRIVATE)
        val cookie = prefs.getString(OrderMonitorService.KEY_COOKIE, "") ?: ""
        if (cookie.contains("dubrak_staff_session=")) {
            ContextCompat.startForegroundService(
                context,
                Intent(context, OrderMonitorService::class.java)
            )
        }
    }
}
