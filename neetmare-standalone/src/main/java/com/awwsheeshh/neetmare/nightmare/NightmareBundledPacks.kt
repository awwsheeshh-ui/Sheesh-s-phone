package com.awwsheeshh.neetmare.nightmare

import android.content.Context

/**
 * Installs packs shipped inside the standalone APK exactly once per pack id.
 * Existing manual or Shytstore-installed copies are preserved by NightmareStore.
 */
object NightmareBundledPacks {
    private val ASSETS = listOf(
        "question-packs/neet-biology-pyq-2005-2026.json"
    )

    fun installMissing(context: Context, kv: NightmareKv, now: Long) {
        val installed = NightmareStore.packs(kv).mapTo(mutableSetOf()) { it.optString("pack_id") }
        for (asset in ASSETS) {
            try {
                val json = context.assets.open(asset).bufferedReader().use { it.readText() }
                val packId = org.json.JSONObject(json).optString("pack_id")
                if (packId.isNotEmpty() && !installed.contains(packId)) {
                    val result = NightmareStore.importPack(kv, json, "bundled", now)
                    if (result.optBoolean("ok", false)) installed.add(packId)
                }
            } catch (_: Exception) {
                // A bundled pack must never prevent the app from opening.
            }
        }
    }
}
