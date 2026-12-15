package com.awwsheeshh.sheeshsphone.backup

import android.content.Context
import android.content.Intent
import com.awwsheeshh.sheeshsphone.R
import com.awwsheeshh.sheeshsphone.RumiAppProfile
import com.awwsheeshh.sheeshsphone.RumiPreferences
import com.awwsheeshh.sheeshsphone.RumiToolkitPreferences
import com.awwsheeshh.sheeshsphone.RumiToolkitSlotConfig
import com.awwsheeshh.sheeshsphone.SheeshDatabaseHelper
import com.awwsheeshh.sheeshsphone.rumi2.Rumi2AlarmManager
import com.awwsheeshh.sheeshsphone.rumi2.Rumi2Database
import com.google.android.gms.auth.GoogleAuthUtil
import com.google.android.gms.auth.api.signin.GoogleSignIn
import com.google.android.gms.auth.api.signin.GoogleSignInAccount
import com.google.android.gms.auth.api.signin.GoogleSignInOptions
import com.google.android.gms.common.api.Scope
import org.json.JSONArray
import org.json.JSONObject
import java.io.File

class AndroidBackupGateway(
    private val context: Context,
    private val db: SheeshDatabaseHelper,
    private val primaryScope: String = DEFAULT_SCOPE
) : BackupDataGateway {

    companion object {
        const val DEFAULT_SCOPE = "shytphone:user:1:"
    }

    override fun getSnapshot(scope: String, feature: String): SheeshDatabaseHelper.SnapshotRecord? {
        val rec = db.loadSnapshot(scope, feature)
        return if (rec.data != null) rec else null
    }

    override fun putSnapshot(scope: String, feature: String, dataJson: String, revision: Int) {
        db.saveSnapshot(
            scope = scope,
            feature = feature,
            data = dataJson,
            revision = revision,
            updatedAt = System.currentTimeMillis() / 1000L
        )
    }

    override fun listKvEntries(prefixFilters: List<String>, exactKeys: List<String>): Map<String, String> {
        val raw = JSONObject(db.getAllKvJson(primaryScope))
        val out = linkedMapOf<String, String>()
        val keys = raw.keys()
        while (keys.hasNext()) {
            val k = keys.next()
            val stripped = k.removePrefix(primaryScope)
            val matchesPrefix = prefixFilters.any { p ->
                k.startsWith(p) || stripped.startsWith(p)
            }
            val matchesExact = exactKeys.any { ex -> k == ex || stripped == ex }
            if (matchesPrefix || matchesExact) {
                out[k] = raw.optString(k, "")
            }
        }
        return out
    }

    override fun putKvEntry(scope: String, fullKey: String, value: String) {
        db.setKv(scope, fullKey, value)
    }

    override fun getNotePin(scope: String): Triple<String, String, Int>? = db.getNotePinFull(scope)

    override fun restoreNotePin(scope: String, salt: String, pinHash: String, iterations: Int) {
        db.restoreNotePinFull(scope, salt, pinHash, iterations)
    }

    override fun getOmnitrixSecurity(): OmnitrixSecurityBackupRecord? {
        val rec = db.getSecurityHashRecord() ?: return null
        return OmnitrixSecurityBackupRecord(rec.salt, rec.pinHash, rec.iterations, rec.lockEnabled)
    }

    override fun restoreOmnitrixSecurity(record: OmnitrixSecurityBackupRecord) {
        db.restoreSecurityHashRecord(record.salt, record.pinHash, record.iterations, record.lockEnabled)
    }

    override fun listMedia(kind: String): List<SheeshDatabaseHelper.MediaItemRecord> =
        db.listAllMediaRecords(kind)

    override fun upsertMedia(record: SheeshDatabaseHelper.MediaItemRecord): Long =
        db.upsertMediaRecordFromBackup(record)

    override fun listJournalMedia(): List<SheeshDatabaseHelper.JournalMediaRecord> =
        db.listAllJournalMediaRecords()

    override fun upsertJournalMedia(record: SheeshDatabaseHelper.JournalMediaRecord): Long =
        db.upsertJournalMediaFromBackup(record)

    override fun exportRumiConfigJson(): JSONObject {
        return JSONObject().apply {
            put("enabled", RumiPreferences.isEnabled(context))
            put("hidden", RumiPreferences.isHidden(context))
            put("speechBubbles", RumiPreferences.isSpeechBubbles(context))
            put("context", RumiPreferences.toSettingsJson(context))
        }
    }

    override fun importRumiConfigJson(obj: JSONObject) {
        if (obj.has("enabled")) RumiPreferences.setEnabled(context, obj.optBoolean("enabled", false))
        if (obj.has("hidden")) RumiPreferences.setHidden(context, obj.optBoolean("hidden", false))
        if (obj.has("speechBubbles")) RumiPreferences.setSpeechBubbles(context, obj.optBoolean("speechBubbles", true))
        val ctxObj = obj.optJSONObject("context") ?: return
        if (ctxObj.has("contextAwarenessEnabled")) RumiPreferences.setContextAwarenessEnabled(context, ctxObj.optBoolean("contextAwarenessEnabled", true))
        if (ctxObj.has("animationIntensity")) RumiPreferences.setAnimationIntensity(context, ctxObj.optString("animationIntensity", "normal"))
        if (ctxObj.has("globalQuietMode")) RumiPreferences.setGlobalQuietMode(context, ctxObj.optBoolean("globalQuietMode", false))
        if (ctxObj.has("randomBehaviour")) RumiPreferences.setRandomBehaviourEnabled(context, ctxObj.optBoolean("randomBehaviour", true))
        if (ctxObj.has("batteryFriendlyMode")) RumiPreferences.setBatteryFriendlyMode(context, ctxObj.optBoolean("batteryFriendlyMode", false))
        if (ctxObj.has("quietStartHour")) RumiPreferences.setQuietStartHour(context, ctxObj.optInt("quietStartHour", 23))
        if (ctxObj.has("quietEndHour")) RumiPreferences.setQuietEndHour(context, ctxObj.optInt("quietEndHour", 6))
        if (ctxObj.has("musicReactions")) RumiPreferences.setMusicReactions(context, ctxObj.optBoolean("musicReactions", true))
        if (ctxObj.has("videoReactions")) RumiPreferences.setVideoReactions(context, ctxObj.optBoolean("videoReactions", true))
        if (ctxObj.has("typingReactions")) RumiPreferences.setTypingReactions(context, ctxObj.optBoolean("typingReactions", true))
        if (ctxObj.has("browsingReactions")) RumiPreferences.setBrowsingReactions(context, ctxObj.optBoolean("browsingReactions", true))
        if (ctxObj.has("gamingReactions")) RumiPreferences.setGamingReactions(context, ctxObj.optBoolean("gamingReactions", true))
        if (ctxObj.has("readingReactions")) RumiPreferences.setReadingReactions(context, ctxObj.optBoolean("readingReactions", true))
        if (ctxObj.has("chargingReactions")) RumiPreferences.setChargingReactions(context, ctxObj.optBoolean("chargingReactions", true))
        if (ctxObj.has("notificationReactions")) RumiPreferences.setNotificationReactions(context, ctxObj.optBoolean("notificationReactions", true))
        if (ctxObj.has("nightBehaviour")) RumiPreferences.setNightBehaviour(context, ctxObj.optBoolean("nightBehaviour", true))
    }

    override fun exportRumiCustomizationsJson(): JSONObject {
        val profilesArr = JSONArray()
        RumiPreferences.getCustomAppProfiles(context).values.forEach { p ->
            profilesArr.put(p.toJson())
        }
        return JSONObject().apply {
            put("x_frac", RumiPreferences.getXFraction(context).toDouble())
            put("y_frac", RumiPreferences.getYFraction(context).toDouble())
            put("size_dp", RumiPreferences.getSizeDp(context))
            put("opacity", RumiPreferences.getOpacity(context).toDouble())
            put("mood", RumiPreferences.getMood(context))
            put("sleeping", RumiPreferences.isSleeping(context))
            put("active_mascot", RumiPreferences.getActiveMascotId(context))
            put("app_profiles", profilesArr)
            put("home_profile", RumiPreferences.getHomeProfile(context))
        }
    }

    override fun importRumiCustomizationsJson(obj: JSONObject) {
        obj.optJSONObject("home_profile")?.let { RumiPreferences.setHomeProfile(context, it) }
        if (obj.has("x_frac") && obj.has("y_frac")) {
            RumiPreferences.setPositionFraction(
                context,
                obj.optDouble("x_frac", 0.92).toFloat(),
                obj.optDouble("y_frac", 0.56).toFloat()
            )
        }
        if (obj.has("size_dp")) RumiPreferences.setSizeDp(context, obj.optInt("size_dp", 88))
        if (obj.has("opacity")) RumiPreferences.setOpacity(context, obj.optDouble("opacity", 1.0).toFloat())
        if (obj.has("mood")) RumiPreferences.setMood(context, obj.optString("mood", "idle"))
        if (obj.has("sleeping")) RumiPreferences.setSleeping(context, obj.optBoolean("sleeping", false))
        // Additive key: backups made before BLUE have none and keep the current (default Rumi) mascot.
        if (obj.has("active_mascot")) RumiPreferences.setActiveMascotId(context, obj.optString("active_mascot", "rumi"))
        val profilesArr = obj.optJSONArray("app_profiles")
        if (profilesArr != null) {
            for (i in 0 until profilesArr.length()) {
                val pObj = profilesArr.optJSONObject(i) ?: continue
                val profile = RumiAppProfile.fromJson(pObj) ?: continue
                RumiPreferences.saveAppProfile(context, profile)
            }
        }
    }

    override fun exportRumiToolkitJson(): JSONObject {
        val slotsArr = JSONArray()
        RumiToolkitPreferences.getSlots(context).forEach { slotsArr.put(it.toJson()) }
        return JSONObject().apply {
            put("open_gesture", RumiToolkitPreferences.getOpenGesture(context))
            put("slots", slotsArr)
        }
    }

    override fun exportRumiDailyReportsJson(scope: String): JSONObject {
        val accountId = accountIdFromScope(scope) ?: return JSONObject().put("version", 1)
        return com.awwsheeshh.sheeshsphone.RumiDailyReportScheduler.exportBackup(context, accountId)
    }

    override fun importRumiDailyReportsJson(scope: String, obj: JSONObject): Boolean {
        val accountId = accountIdFromScope(scope) ?: return false
        return com.awwsheeshh.sheeshsphone.RumiDailyReportScheduler.importBackup(context, accountId, obj)
    }

    /**
     * Local-AI diagnostics are device facts, not user data: which handset ran
     * the gate, its SoC, backend, latency and memory. They are stored per
     * install rather than per account, so the scope is accepted for interface
     * consistency but does not partition the payload — restoring another
     * account's report would otherwise silently claim this device passed.
     */
    override fun exportRumiAiDiagnosticsJson(scope: String): JSONObject =
        com.awwsheeshh.sheeshsphone.RumiAiReportStore.exportBackup(context)

    override fun importRumiAiDiagnosticsJson(scope: String, obj: JSONObject): Boolean =
        com.awwsheeshh.sheeshsphone.RumiAiReportStore.importBackup(context, obj)

    override fun exportRumi2StateJson(): JSONObject =
        Rumi2Database.getInstance(context).exportForBackup()

    override fun importRumi2StateJson(obj: JSONObject, replaceMode: Boolean): Int {
        val n = Rumi2Database.getInstance(context).importFromBackup(obj, replaceMode)
        Rumi2AlarmManager.rearmAll(context)
        return n
    }

    override fun exportRumiRuntimeAttachments(): List<BackupAttachmentSpec> {
        return listOf(File(context.filesDir, "rumi2-models"), File(context.filesDir, "rumi-ai")).flatMap { root ->
            if (!root.exists()) emptyList() else root.walkTopDown().filter { it.isFile }.map { file ->
                val relative = file.relativeTo(context.filesDir).invariantSeparatorsPath
                val digest = java.security.MessageDigest.getInstance("SHA-256")
                file.inputStream().buffered().use { input ->
                    val buffer = ByteArray(64 * 1024)
                    while (true) { val n = input.read(buffer); if (n < 0) break; digest.update(buffer, 0, n) }
                }
                BackupAttachmentSpec(
                    relativePath = "rumi-runtime/$relative",
                    sourceFile = file,
                    mimeType = "application/octet-stream",
                    sha256 = digest.digest().joinToString("") { "%02x".format(it) },
                    sizeBytes = file.length()
                )
            }.toList()
        }
    }

    override fun restoreRumiRuntimeFiles(extractedRoot: File): Boolean {
        if (!extractedRoot.exists()) return true
        extractedRoot.walkTopDown().filter { it.isFile }.forEach { source ->
            val relative = source.relativeTo(extractedRoot).invariantSeparatorsPath
            require(relative.split('/').none { it == ".." }) { "Unsafe Rumi runtime path" }
            val target = File(context.filesDir, relative)
            require(target.canonicalPath.startsWith(context.filesDir.canonicalPath + File.separator)) {
                "Rumi runtime path escaped app storage"
            }
            target.parentFile?.mkdirs()
            source.copyTo(target, overwrite = true)
        }
        return true
    }

    override fun exportRumiMemoryJson(): JSONObject {
        val memories = JSONArray(db.loadDocs("memories"))
        // Private and sensitive memories/settings are protected by the archive encryption layer.
        return JSONObject().put("schema", 1).put("memories", memories)
            .put("settings", JSONObject(db.loadDocs("settings")))
    }

    override fun importRumiMemoryJson(obj: JSONObject): Boolean {
        if (obj.optInt("schema", 0) != 1) return false
        val merged = com.awwsheeshh.sheeshsphone.RumiSchema.mergeMemories(JSONArray(db.loadDocs("memories")), obj.optJSONArray("memories") ?: JSONArray())
        db.replaceDocs("memories", merged.toString())
        // Consent is only ever restored in its safer direction: a backup cannot switch implicit learning on.
        val current = JSONObject(db.loadDocs("settings"))
        obj.optJSONObject("settings")?.optJSONObject("categories")?.let { current.put("categories", it) }
        current.put("implicitLearning", current.optBoolean("implicitLearning", false))
        db.replaceDocs("settings", current.toString())
        return true
    }

    private fun accountIdFromScope(scope: String): String? {
        if (scope.contains(":guest:")) return "guest"
        val scopedOwner = Regex("(?:^|:)user:([0-9]{1,24})(?::|$)").find(scope)?.groupValues?.getOrNull(1)
        if (scopedOwner != null) return scopedOwner
        val activeOwner = RumiPreferences.getActiveHomeProfile(context).optString("ownerAccountId", "")
        return activeOwner.takeIf { it.matches(Regex("[0-9]{1,24}")) || it == "guest" }
    }

    override fun importRumiToolkitJson(obj: JSONObject) {
        if (obj.has("open_gesture")) {
            RumiToolkitPreferences.setOpenGesture(context, obj.optString("open_gesture", "double_tap"))
        }
        val slotsArr = obj.optJSONArray("slots")
        if (slotsArr != null) {
            val parsed = mutableListOf<RumiToolkitSlotConfig>()
            for (i in 0 until slotsArr.length()) {
                val sObj = slotsArr.optJSONObject(i) ?: continue
                RumiToolkitSlotConfig.fromJson(sObj)?.let { parsed.add(it) }
            }
            if (parsed.isNotEmpty()) {
                RumiToolkitPreferences.saveSlots(context, parsed)
            }
        }
    }
}

class AndroidBackupMetadataStore(context: Context) : BackupMetadataStore {
    private val prefs = context.applicationContext.getSharedPreferences("sheesh_backup_meta", Context.MODE_PRIVATE)

    override fun loadChainState(): BackupChainState {
        val fpRaw = prefs.getString("chain_fingerprints", "{}") ?: "{}"
        val fpMap = linkedMapOf<String, String>()
        runCatching {
            val obj = JSONObject(fpRaw)
            val keys = obj.keys()
            while (keys.hasNext()) {
                val k = keys.next()
                fpMap[k] = obj.optString(k, "")
            }
        }
        return BackupChainState(
            lastBaseBackupId = prefs.getString("chain_base_id", null),
            lastBackupId = prefs.getString("chain_last_id", null),
            sequenceNumber = prefs.getInt("chain_seq", 0),
            moduleFingerprints = fpMap,
            lastBackupTimestamp = prefs.getLong("last_backup_ts", 0L)
        )
    }

    override fun saveChainState(state: BackupChainState) {
        val fpObj = JSONObject()
        state.moduleFingerprints.forEach { (k, v) -> fpObj.put(k, v) }
        prefs.edit()
            .putString("chain_base_id", state.lastBaseBackupId)
            .putString("chain_last_id", state.lastBackupId)
            .putInt("chain_seq", state.sequenceNumber)
            .putString("chain_fingerprints", fpObj.toString())
            .putLong("last_backup_ts", state.lastBackupTimestamp)
            .apply()
    }

    override fun recordRestoreEvent(backupId: String, timestamp: Long, summary: String) {
        prefs.edit()
            .putLong("last_restore_ts", timestamp)
            .putString("last_restore_id", backupId)
            .putString("last_restore_summary", summary)
            .apply()
    }

    override fun getLastRestoreInfo(): Pair<Long, String?> {
        return prefs.getLong("last_restore_ts", 0L) to prefs.getString("last_restore_id", null)
    }

    override fun getLastBackupError(): String? = prefs.getString("last_backup_error", null)

    override fun setLastBackupError(error: String?) {
        prefs.edit().putString("last_backup_error", error).apply()
    }

    override fun getLastBackupStatus(): String =
        prefs.getString("last_backup_status", "No backup created yet") ?: "No backup created yet"

    override fun setLastBackupStatus(status: String) {
        prefs.edit().putString("last_backup_status", status).apply()
    }
}

class AndroidDriveAuthClient(private val context: Context) : DriveAuthClient {
    private fun getConfiguredClientId(): String {
        return runCatching {
            context.getString(R.string.sheesh_google_drive_client_id).trim()
        }.getOrDefault("")
    }

    fun isOAuthConfigured(): Boolean = getConfiguredClientId().isNotBlank()

    fun buildSignInIntent(): Intent? {
        val clientId = getConfiguredClientId()
        if (clientId.isBlank()) return null
        val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestEmail()
            .requestScopes(Scope(GoogleDriveBackupProvider.DRIVE_APPDATA_SCOPE))
            .requestServerAuthCode(clientId)
            .build()
        return GoogleSignIn.getClient(context, gso).signInIntent
    }

    override fun getStatus(): DriveAuthStatus {
        if (!isOAuthConfigured()) {
            return DriveAuthStatus(
                configured = false,
                connected = false,
                message = "Google Drive OAuth Client ID is not configured in this build. Local backups work offline anytime."
            )
        }
        val account: GoogleSignInAccount? = GoogleSignIn.getLastSignedInAccount(context)
        if (account == null) {
            return DriveAuthStatus(
                configured = true,
                connected = false,
                message = "Not signed in to Google Drive."
            )
        }
        val scope = Scope(GoogleDriveBackupProvider.DRIVE_APPDATA_SCOPE)
        val hasScope = GoogleSignIn.hasPermissions(account, scope)
        return DriveAuthStatus(
            configured = true,
            connected = true,
            accountEmail = account.email,
            displayName = account.displayName,
            scopeGranted = hasScope,
            message = if (hasScope) "Connected to Google Drive App Data" else "Drive appData permission not granted"
        )
    }

    override fun getAccessToken(): String {
        val account = GoogleSignIn.getLastSignedInAccount(context)
            ?: throw BackupProviderException("Not signed in to Google Drive.")
        val androidAccount = account.account
            ?: throw BackupProviderException("Google account details unavailable.")
        val scopeStr = "oauth2:${GoogleDriveBackupProvider.DRIVE_APPDATA_SCOPE}"
        return try {
            GoogleAuthUtil.getToken(context, androidAccount, scopeStr)
        } catch (t: Throwable) {
            throw BackupProviderException("Unable to acquire Google Drive OAuth token: ${t.message}", t)
        }
    }

    override fun disconnect() {
        val clientId = getConfiguredClientId()
        if (clientId.isBlank()) return
        val gso = GoogleSignInOptions.Builder(GoogleSignInOptions.DEFAULT_SIGN_IN)
            .requestEmail()
            .requestScopes(Scope(GoogleDriveBackupProvider.DRIVE_APPDATA_SCOPE))
            .build()
        GoogleSignIn.getClient(context, gso).signOut()
    }
}

/**
 * Shared singleton factory for SheeshBackupPlugin and WorkManager background worker.
 */
object BackupEngineProvider {
    @Volatile
    private var instance: BackupEngine? = null

    fun getOrCreate(context: Context): BackupEngine {
        return instance ?: synchronized(this) {
            instance ?: buildEngine(context.applicationContext).also { instance = it }
        }
    }

    fun getDriveAuthClient(context: Context): AndroidDriveAuthClient =
        AndroidDriveAuthClient(context.applicationContext)

    private fun buildEngine(appCtx: Context): BackupEngine {
        val db = SheeshDatabaseHelper.getInstance(appCtx)
        val gateway = AndroidBackupGateway(appCtx, db)
        val registry = BackupRegistry()
        val migrationManager = BackupMigrationManager()
        BackupBuiltinRegistrar.registerAll(registry, migrationManager, gateway)

        val encryptionManager = BackupEncryptionManager(AndroidKeystoreDeviceKeyProvider())
        val serializer = BackupSerializer(encryptionManager)
        val validator = BackupValidator(registry)
        val metadataStore = AndroidBackupMetadataStore(appCtx)
        val backupsDir = File(appCtx.filesDir, "backups").apply { mkdirs() }
        val workDir = File(appCtx.cacheDir, "backup_work").apply { mkdirs() }
        val mediaRoot = File(appCtx.filesDir, "media").apply { mkdirs() }

        val localProvider = LocalBackupProvider(backupsDir, serializer)
        val driveProvider = GoogleDriveBackupProvider(AndroidDriveAuthClient(appCtx))

        val appVersion = runCatching {
            appCtx.packageManager.getPackageInfo(appCtx.packageName, 0).versionName ?: "1.0.0"
        }.getOrDefault("1.0.0")

        val txRunner = object : BackupTransactionRunner {
            override fun runInTransaction(block: () -> Unit) {
                db.runInTransaction { block() }
            }
        }
        val unknownStore = object : UnknownModuleStore {
            override fun saveUnknownModule(moduleId: String, schemaVersion: Int, payloadJson: String, sourceBackupId: String) {
                db.savePreservedUnknownModule(moduleId, schemaVersion, payloadJson, sourceBackupId)
            }
            override fun listUnknownModules(): List<PreservedUnknownModuleEntry> {
                return db.listPreservedUnknownModules().map {
                    PreservedUnknownModuleEntry(it.moduleId, it.schemaVersion, it.payloadJson, it.sourceBackupId)
                }
            }
        }
        val schemaStore = object : ModuleSchemaStateStore {
            override fun saveSchemaState(moduleId: String, moduleVersion: Int, schemaVersion: Int, fingerprint: String) {
                db.saveModuleSchemaState(moduleId, moduleVersion, schemaVersion, fingerprint)
            }
        }

        val restoreManager = BackupRestoreManager(
            registry = registry,
            serializer = serializer,
            validator = validator,
            migrationManager = migrationManager,
            transactionRunner = txRunner,
            unknownModuleStore = unknownStore,
            schemaStateStore = schemaStore,
            metadataStore = metadataStore,
            scope = AndroidBackupGateway.DEFAULT_SCOPE,
            appVersion = appVersion,
            mediaRootDir = mediaRoot,
            workRootDir = workDir
        )

        return BackupEngine(
            registry = registry,
            encryptionManager = encryptionManager,
            serializer = serializer,
            validator = validator,
            migrationManager = migrationManager,
            restoreManager = restoreManager,
            metadataStore = metadataStore,
            unknownModuleStore = unknownStore,
            localProvider = localProvider,
            driveProvider = driveProvider,
            scope = AndroidBackupGateway.DEFAULT_SCOPE,
            appVersion = appVersion,
            workRootDir = workDir
        )
    }
}
