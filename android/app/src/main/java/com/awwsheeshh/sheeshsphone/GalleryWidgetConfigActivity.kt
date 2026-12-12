package com.awwsheeshh.sheeshsphone

import android.app.Activity
import android.appwidget.AppWidgetManager
import android.content.Intent
import android.graphics.Color
import android.graphics.Typeface
import android.os.Bundle
import android.view.Gravity
import android.widget.Button
import android.widget.LinearLayout
import android.widget.ScrollView
import android.widget.TextView

/**
 * Widget configuration screen. Launchers open it when a Widget Gallery widget is placed (or
 * reconfigured). If the user came from "Add to Android" inside the app, the chosen design is
 * already waiting in the pending queue and the widget is bound without showing anything.
 * Widgets added from the launcher's own picker choose from the Android widgets saved in the gallery.
 */
class GalleryWidgetConfigActivity : Activity() {

    override fun onCreate(savedInstanceState: Bundle?) {
        super.onCreate(savedInstanceState)
        setResult(RESULT_CANCELED)
        val widgetId = intent?.getIntExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, AppWidgetManager.INVALID_APPWIDGET_ID) ?: AppWidgetManager.INVALID_APPWIDGET_ID
        if (widgetId == AppWidgetManager.INVALID_APPWIDGET_ID) { finish(); return }

        if (GalleryWidgetStore.instanceIdFor(this, widgetId) == null) {
            val pending = GalleryWidgetStore.takePending(this)
            if (pending != null && GalleryWidgetStore.instance(this, pending) != null) { finishWith(widgetId, pending); return }
        }

        val dp = resources.displayMetrics.density
        val column = LinearLayout(this).apply { orientation = LinearLayout.VERTICAL; setPadding((20 * dp).toInt(), (20 * dp).toInt(), (20 * dp).toInt(), (12 * dp).toInt()) }
        column.addView(TextView(this).apply { text = "Choose a widget"; textSize = 20f; setTypeface(typeface, Typeface.BOLD) })
        val list = GalleryWidgetStore.instances(this)
        if (list.length() == 0) {
            column.addView(TextView(this).apply {
                text = "You haven't added any Android widgets yet.\n\nOpen Sheesh's Phone → Widget Gallery, customise a design and choose “Add to Android”."
                textSize = 14f; setPadding(0, (12 * dp).toInt(), 0, (12 * dp).toInt())
            })
            column.addView(Button(this).apply { text = "Open Widget Gallery"; setOnClickListener {
                startActivity(Intent(this@GalleryWidgetConfigActivity, MainActivity::class.java).apply { flags = Intent.FLAG_ACTIVITY_NEW_TASK or Intent.FLAG_ACTIVITY_CLEAR_TOP; putExtra("sheeshWidgetRoute", "widgetGallery") }); finish() } })
        } else {
            for (i in 0 until list.length()) {
                val inst = list.optJSONObject(i) ?: continue
                val name = inst.optString("name").ifEmpty { inst.optString("designId") }
                column.addView(Button(this).apply {
                    text = "$name\n${inst.optString("type").replaceFirstChar { it.uppercase() }} · ${inst.optString("size")}"
                    isAllCaps = false; gravity = Gravity.START or Gravity.CENTER_VERTICAL
                    setOnClickListener { finishWith(widgetId, inst.optString("id")) }
                })
            }
        }
        column.addView(Button(this).apply { text = "Cancel"; setTextColor(Color.GRAY); setOnClickListener { finish() } })
        setContentView(ScrollView(this).apply { addView(column) })
    }

    private fun finishWith(widgetId: Int, instanceId: String) {
        GalleryWidgetStore.bind(this, widgetId, instanceId)
        GalleryWidgetProvider.refreshAll(this)
        setResult(RESULT_OK, Intent().putExtra(AppWidgetManager.EXTRA_APPWIDGET_ID, widgetId))
        finish()
    }
}
