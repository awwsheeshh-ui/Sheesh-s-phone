package com.awwsheeshh.sheeshsphone

import android.content.BroadcastReceiver
import android.content.Context
import android.content.Intent
import android.content.pm.PackageInstaller

/** Receives the result of a Shytstore install session, and shows Android's own confirmation UI when asked. */
class ShytstoreInstallReceiver : BroadcastReceiver() {
    override fun onReceive(context: Context, intent: Intent) {
        val status = intent.getIntExtra(PackageInstaller.EXTRA_STATUS, PackageInstaller.STATUS_FAILURE)
        val message = intent.getStringExtra(PackageInstaller.EXTRA_STATUS_MESSAGE).orEmpty()
        val sessionId = intent.getIntExtra(PackageInstaller.EXTRA_SESSION_ID, -1)
        val packageName = intent.getStringExtra("packageName").orEmpty()

        if (status == PackageInstaller.STATUS_PENDING_USER_ACTION) {
            ShytstoreInstallState.record(sessionId, packageName, status, "Waiting for Android to confirm the install")
            @Suppress("DEPRECATION")
            val confirmation = intent.getParcelableExtra<Intent>(Intent.EXTRA_INTENT)
            if (confirmation != null) {
                confirmation.addFlags(Intent.FLAG_ACTIVITY_NEW_TASK)
                try { context.startActivity(confirmation) } catch (_: Exception) { /* surfaced through getInstallStatus */ }
            }
            return
        }

        val text = message.ifBlank {
            when (status) {
                PackageInstaller.STATUS_SUCCESS -> "Installed"
                PackageInstaller.STATUS_FAILURE_ABORTED -> "Install was cancelled"
                PackageInstaller.STATUS_FAILURE_BLOCKED -> "Install was blocked by this device"
                PackageInstaller.STATUS_FAILURE_CONFLICT -> "This app conflicts with an installed package"
                PackageInstaller.STATUS_FAILURE_INCOMPATIBLE -> "This app is not compatible with this device"
                PackageInstaller.STATUS_FAILURE_INVALID -> "Android rejected the package as invalid"
                PackageInstaller.STATUS_FAILURE_STORAGE -> "Not enough storage to install this app"
                else -> "Android could not install this app"
            }
        }
        ShytstoreInstallState.record(sessionId, packageName, status, text)
    }
}
