package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.content.Context
import android.content.Intent
import android.media.projection.MediaProjectionManager
import android.os.Bundle

/**
 * Transparent single-shot Activity used solely to present Android's required
 * MediaProjection screen-capture consent dialog when the user taps Screenshot
 * in Rumi's companion panel, or to open Device Admin / Settings consent flows.
 */
class RumiScreenshotConsentActivity : Activity() {

    companion object {
        const val EXTRA_MODE = "mode"
        const val MODE_SCREENSHOT = "screenshot"
        const val MODE_DEVICE_ADMIN = "device_admin"
        private const val REQ_MEDIA_PROJECTION = 9101
        private const val REQ_DEVICE_ADMIN = 9102
    }

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        when (intent?.getStringExtra(EXTRA_MODE) ?: MODE_SCREENSHOT) {
            MODE_DEVICE_ADMIN -> {
                val addAdminIntent = Intent(android.app.admin.DevicePolicyManager.ACTION_ADD_DEVICE_ADMIN).apply {
                    putExtra(
                        android.app.admin.DevicePolicyManager.EXTRA_DEVICE_ADMIN,
                        RumiDeviceAdminReceiver.componentName(this@RumiScreenshotConsentActivity)
                    )
                    putExtra(
                        android.app.admin.DevicePolicyManager.EXTRA_ADD_EXPLANATION,
                        getString(R.string.rumi_device_admin_description)
                    )
                }
                try {
                    startActivityForResult(addAdminIntent, REQ_DEVICE_ADMIN)
                } catch (_: Exception) {
                    finish()
                }
            }
            else -> {
                val mpm = getSystemService(Context.MEDIA_PROJECTION_SERVICE) as? MediaProjectionManager
                if (mpm == null) {
                    notifyScreenshotResult(Activity.RESULT_CANCELED, null)
                    finish()
                    return
                }
                try {
                    startActivityForResult(mpm.createScreenCaptureIntent(), REQ_MEDIA_PROJECTION)
                } catch (_: Exception) {
                    notifyScreenshotResult(Activity.RESULT_CANCELED, null)
                    finish()
                }
            }
        }
    }

    @Deprecated("Deprecated in Java")
    override fun onActivityResult(requestCode: Int, resultCode: Int, data: Intent?) {
        super.onActivityResult(requestCode, resultCode, data)
        if (requestCode == REQ_MEDIA_PROJECTION) {
            notifyScreenshotResult(resultCode, data)
        } else if (requestCode == REQ_DEVICE_ADMIN) {
            RumiFloatingService.stateListener?.invoke()
        }
        finish()
    }

    private fun notifyScreenshotResult(resultCode: Int, data: Intent?) {
        val svcIntent = Intent(this, RumiFloatingService::class.java).apply {
            action = RumiFloatingService.ACTION_SCREENSHOT_RESULT
            putExtra(RumiFloatingService.EXTRA_RESULT_CODE, resultCode)
            if (data != null) putExtra(RumiFloatingService.EXTRA_RESULT_DATA, data)
        }
        try {
            startService(svcIntent)
        } catch (_: Exception) {}
    }
}
