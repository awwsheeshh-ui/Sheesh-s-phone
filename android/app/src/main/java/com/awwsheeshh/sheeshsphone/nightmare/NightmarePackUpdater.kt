package com.awwsheeshh.sheeshsphone.nightmare

import org.json.JSONArray
import org.json.JSONObject
import java.net.HttpURLConnection
import java.net.URL
import java.security.MessageDigest

/**
 * Shytstore question-pack updates. The catalog is one small JSON manifest on
 * GitHub (HTTPS only, host allow-listed). Each entry carries the pack URL, the
 * SHA-256 of the exact file and the version it claims; a pack is installed only
 * if the digest matches AND the engine accepts it, so a truncated download, a
 * tampered file or a pack written for a newer engine can never land.
 *
 * Installing is all-or-nothing: NightmareStore.importPack writes the new pack
 * only after validation, so a failed update leaves the old copy working.
 */
object NightmarePackUpdater {

    const val MANIFEST_URL = "https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/question-packs/manifest.json"
    const val MAX_PACK_BYTES = 4 * 1024 * 1024
    private val ALLOWED_HOSTS = setOf("raw.githubusercontent.com", "github.com", "objects.githubusercontent.com")

    data class PackRef(val packId: String, val version: Int, val url: String, val sha256: String, val name: String)

    fun hostAllowed(url: String): Boolean = try {
        val parsed = URL(url)
        parsed.protocol == "https" && ALLOWED_HOSTS.contains(parsed.host.lowercase())
    } catch (_: Exception) {
        false
    }

    fun sha256(bytes: ByteArray): String =
        MessageDigest.getInstance("SHA-256").digest(bytes).joinToString("") { "%02x".format(it) }

    fun parseManifest(json: String): List<PackRef> {
        val root = try { JSONObject(json) } catch (_: Exception) { return emptyList() }
        val packs = root.optJSONArray("packs") ?: return emptyList()
        val out = mutableListOf<PackRef>()
        for (i in 0 until packs.length()) {
            val entry = packs.optJSONObject(i) ?: continue
            val id = entry.optString("pack_id", "").trim()
            val url = entry.optString("url", "").trim()
            val sha = entry.optString("sha256", "").trim().lowercase()
            val version = entry.optInt("version", 0)
            if (id.isEmpty() || version < 1 || sha.length != 64) continue
            if (!hostAllowed(url)) continue
            out.add(PackRef(id, version, url, sha, entry.optString("pack_name", id)))
        }
        return out
    }

    /** Default HTTPS fetch; bounded, with a hard timeout. */
    fun download(url: String): ByteArray {
        require(hostAllowed(url)) { "Question packs must come from the allow-listed GitHub host over HTTPS." }
        val connection = URL(url).openConnection() as HttpURLConnection
        connection.connectTimeout = 15_000
        connection.readTimeout = 20_000
        connection.instanceFollowRedirects = false
        connection.setRequestProperty("Accept", "application/json")
        try {
            require(connection.responseCode == 200) { "Question pack download failed (HTTP ${connection.responseCode})." }
            val length = connection.contentLengthLong
            require(length <= MAX_PACK_BYTES) { "Question pack is larger than Nightmare accepts." }
            val bytes = connection.inputStream.use { it.readBytes() }
            require(bytes.size <= MAX_PACK_BYTES) { "Question pack is larger than Nightmare accepts." }
            return bytes
        } finally {
            connection.disconnect()
        }
    }

    /**
     * Checks the manifest and installs every pack that is newer, compatible and
     * verifies. Manually imported packs are left alone; failures are reported,
     * never thrown.
     */
    fun check(
        kv: NightmareKv,
        now: Long,
        manifestUrl: String = MANIFEST_URL,
        fetch: (String) -> ByteArray = ::download
    ): JSONObject {
        val installed = mutableListOf<String>()
        val skipped = mutableListOf<String>()
        val errors = mutableListOf<String>()
        val manifestBytes = try {
            fetch(manifestUrl)
        } catch (e: Exception) {
            return JSONObject()
                .put("installed", JSONArray())
                .put("skipped", JSONArray())
                .put("errors", JSONArray(listOf(e.message ?: "Could not reach Shytstore.")))
        }
        val refs = parseManifest(String(manifestBytes))
        if (refs.isEmpty()) {
            errors.add("The question-pack manifest was empty or unreadable.")
        }
        val current = NightmareStore.packs(kv).associateBy { it.optString("pack_id") }
        refs.forEach { ref ->
            val existing = current[ref.packId]
            if (existing != null && existing.optInt("version", 0) >= ref.version) {
                skipped.add(ref.packId)
                return@forEach
            }
            if (existing != null && existing.optString("source") == "manual") {
                skipped.add(ref.packId)
                return@forEach
            }
            try {
                val bytes = fetch(ref.url)
                if (sha256(bytes) != ref.sha256) {
                    errors.add("${ref.name}: the download did not match its checksum, so it was not installed.")
                    return@forEach
                }
                val result = NightmareStore.importPack(kv, String(bytes), "shytstore", now)
                if (result.optBoolean("ok", false)) installed.add(ref.packId)
                else {
                    val first = result.optJSONArray("errors")?.optString(0).orEmpty()
                    errors.add("${ref.name}: " + first.ifEmpty { "the pack was rejected." })
                }
            } catch (e: Exception) {
                errors.add("${ref.name}: " + (e.message ?: "download failed."))
            }
        }
        return JSONObject()
            .put("installed", JSONArray(installed))
            .put("skipped", JSONArray(skipped))
            .put("errors", JSONArray(errors))
            .put("checkedAt", now)
    }
}
