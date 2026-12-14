package com.awwsheeshh.sheeshsphone.backup

import android.app.Activity
import android.content.Intent
import androidx.activity.result.ActivityResult
import com.getcapacitor.JSArray
import com.getcapacitor.JSObject
import com.getcapacitor.Plugin
import com.getcapacitor.PluginCall
import com.getcapacitor.PluginMethod
import com.getcapacitor.annotation.ActivityCallback
import com.getcapacitor.annotation.CapacitorPlugin
import com.google.android.gms.auth.api.signin.GoogleSignIn
import java.util.concurrent.Executors

@CapacitorPlugin(name = "SheeshBackup")
class SheeshBackupPlugin : Plugin() {
    private val executor = Executors.newSingleThreadExecutor()
    private var pendingExportBackupId: String? = null
    private val cloudProvider: SupabaseBackupProvider by lazy { SupabaseBackupProvider(context, engine.serializer) }

    private val engine: BackupEngine
        get() = BackupEngineProvider.getOrCreate(context)

    @PluginMethod
    fun getStatus(call: PluginCall) {
        executor.execute {
            try {
                val localList = engine.listBackups(engine.localProvider)
                val totalBytes = localList.sumOf { it.sizeBytes }
                val chain = engine.metadataStore.loadChainState()
                val (lastRestoreTs, lastRestoreId) = engine.metadataStore.getLastRestoreInfo()
                val schedule = BackupScheduler.getConfig(context)
                val driveStatus = engine.driveProvider?.getAuthStatus()

                val modulesArr = JSArray()
                engine.registry.getOrderedModules().forEach { mod ->
                    modulesArr.put(JSObject().apply {
                        put("moduleId", mod.moduleId)
                        put("displayName", mod.displayName)
                        put("moduleVersion", mod.moduleVersion)
                        put("schemaVersion", mod.schemaVersion)
                        put("required", mod.required)
                        put("priority", mod.priority)
                    })
                }

                val res = JSObject().apply {
                    put("ok", true)
                    put("formatVersion", BackupFormat.CURRENT_FORMAT_VERSION)
                    put("localCount", localList.size)
                    put("localTotalBytes", totalBytes)
                    put("lastBackupTimestamp", chain.lastBackupTimestamp)
                    put("lastBackupId", chain.lastBackupId ?: "")
                    put("lastBaseBackupId", chain.lastBaseBackupId ?: "")
                    put("sequenceNumber", chain.sequenceNumber)
                    put("lastRestoreTimestamp", lastRestoreTs)
                    put("lastRestoreId", lastRestoreId ?: "")
                    put("lastStatus", engine.metadataStore.getLastBackupStatus())
                    put("lastError", engine.metadataStore.getLastBackupError() ?: "")
                    put("schedule", JSObject(schedule.toJson().toString()))
                    put("modules", modulesArr)
                    put("googleDrive", JSObject().apply {
                        put("configured", driveStatus?.configured == true)
                        put("connected", driveStatus?.connected == true)
                        put("scopeGranted", driveStatus?.scopeGranted == true)
                        put("accountEmail", driveStatus?.accountEmail ?: "")
                        put("displayName", driveStatus?.displayName ?: "")
                        put("message", driveStatus?.message ?: "Google Drive unavailable")
                    })
                }
                call.resolve(res)
            } catch (t: Throwable) {
                call.reject(t.message ?: "Failed to load backup status")
            }
        }
    }

    @PluginMethod
    fun createBackup(call: PluginCall) {
        val description = call.getString("description", "") ?: ""
        val backupType = BackupType.fromWire(call.getString("backupType", "full"))
        val forceFull = call.getBoolean("forceFull", false) ?: false
        val includeMedia = call.getBoolean("includeMediaFiles", true) ?: true
        val password = call.getString("password")?.takeIf { it.isNotEmpty() }
        val useDeviceEncryption = call.getBoolean("useDeviceEncryption", false) ?: false
        val uploadToDrive = call.getBoolean("uploadToDrive", false) ?: false
        val uploadToCloud = call.getBoolean("uploadToCloud", false) ?: false
        val selectedArr = call.getArray("selectedModules")
        val selectedSet = if (selectedArr != null && selectedArr.length() > 0) {
            (0 until selectedArr.length()).mapNotNull { selectedArr.optString(it).takeIf(String::isNotBlank) }.toSet()
        } else null

        executor.execute {
            try {
                if (uploadToCloud && password.isNullOrBlank()) {
                    call.reject("Enter your portable backup password before creating a cloud backup.")
                    return@execute
                }
                if (uploadToCloud && useDeviceEncryption) {
                    call.reject("Cloud backups must use your portable password, not device-only encryption.")
                    return@execute
                }
                if (uploadToCloud && selectedSet != null) {
                    call.reject("Cloud full backups always include every registered app module. Selective full backups are not allowed.")
                    return@execute
                }
                val options = BackupCreateOptions(
                    description = description,
                    backupType = if (uploadToCloud) BackupType.FULL else backupType,
                    forceFull = forceFull || uploadToCloud,
                    includeMediaFiles = includeMedia,
                    password = password,
                    useDeviceEncryption = useDeviceEncryption,
                    selectedModules = selectedSet
                )
                val res = if (uploadToCloud) engine.createBackup(options, cloudProvider) else engine.createBackup(options)
                if (!res.success) {
                    call.reject(res.error ?: "Backup creation failed")
                    return@execute
                }
                var uploadedDrive = false
                var driveError = ""
                val manifest = res.manifest
                val uploadedCloud = uploadToCloud && manifest != null && !res.skippedUnchanged
                if (uploadToDrive && manifest != null && !res.skippedUnchanged) {
                    runCatching {
                        engine.uploadLocalBackupToDrive(manifest.backupId)
                        uploadedDrive = true
                    }.onFailure { err ->
                        driveError = err.message ?: "Drive upload failed"
                    }
                }
                call.resolve(JSObject().apply {
                    put("ok", true)
                    put("skippedUnchanged", res.skippedUnchanged)
                    put("message", res.message)
                    put("backupId", manifest?.backupId ?: "")
                    put("fileName", res.backupFile?.name ?: "")
                    put("uploadedDrive", uploadedDrive)
                    put("uploadedCloud", uploadedCloud)
                    put("driveError", driveError)
                })
            } catch (t: Throwable) {
                call.reject(t.message ?: "Backup creation failed")
            }
        }
    }

    @PluginMethod
    fun listBackups(call: PluginCall) {
        val providerName = call.getString("provider", "local") ?: "local"
        executor.execute {
            try {
                val provider: BackupStorageProvider = when (providerName) {
                    "google_drive" -> engine.driveProvider
                        ?: throw BackupProviderException("Google Drive provider is unavailable.")
                    "supabase" -> cloudProvider
                    else -> engine.localProvider
                }
                val list = engine.listBackups(provider)
                val arr = JSArray()
                list.forEach { d ->
                    arr.put(descriptorToJs(d))
                }
                call.resolve(JSObject().apply {
                    put("ok", true)
                    put("provider", provider.providerId)
                    put("backups", arr)
                })
            } catch (t: Throwable) {
                call.reject(t.message ?: "Failed to list backups")
            }
        }
    }

    @PluginMethod
    fun inspectBackup(call: PluginCall) {
        val backupId = call.getString("backupId") ?: return call.reject("backupId is required")
        val providerName = call.getString("provider", "local") ?: "local"
        executor.execute {
            try {
                val provider: BackupStorageProvider = when (providerName) {
                    "google_drive" -> engine.driveProvider ?: throw BackupProviderException("Google Drive provider unavailable.")
                    "supabase" -> cloudProvider
                    else -> engine.localProvider
                }

                val res = engine.inspectBackup(backupId, provider)
                val out = JSObject().apply {
                    put("ok", res.valid)
                    put("valid", res.valid)
                    put("compatible", res.compatible)
                    put("requiresPassword", res.requiresPassword)
                    put("knownModules", JSArray(res.knownModules))
                    put("unknownModules", JSArray(res.unknownModules))
                    put("missingRequiredModules", JSArray(res.missingRequiredModules))
                    put("compatibilityNotes", JSArray(res.compatibilityNotes))
                    put("errors", JSArray(res.errors))
                    res.manifest?.let { m ->
                        put("manifest", JSObject(m.toJson().toString()))
                    }
                }
                call.resolve(out)
            } catch (t: Throwable) {
                call.reject(t.message ?: "Failed to inspect backup")
            }
        }
    }

    @PluginMethod
    fun restoreBackup(call: PluginCall) {
        val backupId = call.getString("backupId") ?: return call.reject("backupId is required")
        val providerName = call.getString("provider", "local") ?: "local"
        val password = call.getString("password")?.takeIf { it.isNotEmpty() }
        val confirmOverwrite = call.getBoolean("confirmFullOverwrite", false) ?: false
        val restoreMedia = call.getBoolean("restoreMediaFiles", true) ?: true
        val selectedArr = call.getArray("selectedModules")
        val selectedSet = if (selectedArr != null && selectedArr.length() > 0) {
            (0 until selectedArr.length()).mapNotNull { selectedArr.optString(it).takeIf(String::isNotBlank) }.toSet()
        } else null

        executor.execute {
            try {
                val provider: BackupStorageProvider = when (providerName) {
                    "google_drive" -> engine.driveProvider ?: throw BackupProviderException("Google Drive provider unavailable.")
                    "supabase" -> cloudProvider
                    else -> engine.localProvider
                }

                val res = engine.restoreBackup(
                    backupId = backupId,
                    options = BackupRestoreOptions(
                        password = password,
                        selectedModules = selectedSet,
                        confirmFullOverwrite = confirmOverwrite,
                        preserveUnknownModules = true,
                        restoreMediaFiles = restoreMedia
                    ),
                    provider = provider
                )
                if (!res.success) {
                    call.reject(res.error ?: "Restore failed")
                    return@execute
                }
                call.resolve(JSObject().apply {
                    put("ok", true)
                    put("backupId", res.backupId)
                    put("restoredModules", JSArray(res.restoredModules))
                    put("initializedMissingModules", JSArray(res.initializedMissingModules))
                    put("preservedUnknownModules", JSArray(res.preservedUnknownModules))
                    put("warnings", JSArray(res.warnings))
                    put("safetySnapshotId", res.safetySnapshotId ?: "")
                })
            } catch (t: Throwable) {
                call.reject(t.message ?: "Restore failed")
            }
        }
    }

    @PluginMethod
    fun deleteBackup(call: PluginCall) {
        val backupId = call.getString("backupId") ?: return call.reject("backupId is required")
        val providerName = call.getString("provider", "local") ?: "local"
        val forceDeleteDependents = call.getBoolean("forceDeleteDependents", false) ?: false
        executor.execute {
            try {
                val provider: BackupStorageProvider = when (providerName) {
                    "google_drive" -> engine.driveProvider ?: throw BackupProviderException("Google Drive provider unavailable.")
                    "supabase" -> cloudProvider
                    else -> engine.localProvider
                }

                val deleted = engine.deleteBackup(backupId, provider, forceDeleteDependents)
                call.resolve(JSObject().apply {
                    put("ok", deleted)
                    put("deleted", deleted)
                })
            } catch (t: Throwable) {
                call.reject(t.message ?: "Delete failed")
            }
        }
    }

    @PluginMethod
    fun exportBackupSaf(call: PluginCall) {
        val backupId = call.getString("backupId") ?: return call.reject("backupId is required")
        val file = engine.localProvider.findFileForBackupId(backupId)
            ?: return call.reject("Local backup '$backupId' not found")
        pendingExportBackupId = backupId
        val intent = Intent(Intent.ACTION_CREATE_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = BackupFormat.MIME_TYPE
            putExtra(Intent.EXTRA_TITLE, file.name)
        }
        startActivityForResult(call, intent, "onExportSafResult")
    }

    @ActivityCallback
    private fun onExportSafResult(call: PluginCall?, result: ActivityResult) {
        val id = pendingExportBackupId
        pendingExportBackupId = null
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null || id == null) {
            call.resolve(JSObject().put("ok", false).put("cancelled", true))
            return
        }
        val uri = result.data!!.data!!
        executor.execute {
            try {
                context.contentResolver.openOutputStream(uri)?.use { out ->
                    engine.localProvider.exportToStream(id, out)
                } ?: throw BackupProviderException("Unable to open destination file.")
                call.resolve(JSObject().put("ok", true).put("cancelled", false))
            } catch (t: Throwable) {
                call.reject(t.message ?: "Export failed")
            }
        }
    }

    @PluginMethod
    fun importBackupSaf(call: PluginCall) {
        val intent = Intent(Intent.ACTION_OPEN_DOCUMENT).apply {
            addCategory(Intent.CATEGORY_OPENABLE)
            type = "*/*"
        }
        startActivityForResult(call, intent, "onImportSafResult")
    }

    @ActivityCallback
    private fun onImportSafResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK || result.data?.data == null) {
            call.resolve(JSObject().put("ok", false).put("cancelled", true))
            return
        }
        val uri = result.data!!.data!!
        executor.execute {
            try {
                val descriptor = context.contentResolver.openInputStream(uri)?.use { input ->
                    engine.localProvider.importFromStream(input)
                } ?: throw BackupProviderException("Unable to open selected backup file.")
                call.resolve(JSObject().apply {
                    put("ok", true)
                    put("cancelled", false)
                    put("backup", descriptorToJs(descriptor))
                })
            } catch (t: Throwable) {
                call.reject(t.message ?: "Invalid backup archive")
            }
        }
    }

    @PluginMethod
    fun setScheduleConfig(call: PluginCall) {
        val current = BackupScheduler.getConfig(context)
        val updated = BackupScheduleConfig(
            frequency = BackupFrequency.fromWire(call.getString("frequency", current.frequency.wireValue)),
            wifiOnly = call.getBoolean("wifiOnly", current.wifiOnly) ?: current.wifiOnly,
            chargingOnly = call.getBoolean("chargingOnly", current.chargingOnly) ?: current.chargingOnly,
            batteryNotLow = call.getBoolean("batteryNotLow", current.batteryNotLow) ?: current.batteryNotLow,
            autoUploadDrive = call.getBoolean("autoUploadDrive", current.autoUploadDrive) ?: current.autoUploadDrive,
            useDeviceEncryption = call.getBoolean("useDeviceEncryption", current.useDeviceEncryption) ?: current.useDeviceEncryption,
            includeMediaFiles = call.getBoolean("includeMediaFiles", current.includeMediaFiles) ?: current.includeMediaFiles
        )
        BackupScheduler.saveAndApply(context, updated)
        call.resolve(JSObject().apply {
            put("ok", true)
            put("schedule", JSObject(updated.toJson().toString()))
        })
    }

    @PluginMethod
    fun signInCloud(call: PluginCall) {
        val email = call.getString("email") ?: return call.reject("Email is required.")
        val password = call.getString("password") ?: return call.reject("Password is required.")
        executor.execute {
            try {
                val user = cloudProvider.signIn(email, password)
                call.resolve(JSObject().put("ok", true).put("email", user.email).put("userId", user.userId))
            } catch (t: Throwable) { call.reject(t.message ?: "Cloud sign-in failed.") }
        }
    }

    @PluginMethod
    fun signUpCloud(call: PluginCall) {
        val email = call.getString("email") ?: return call.reject("Email is required.")
        val password = call.getString("password") ?: return call.reject("Password is required.")
        executor.execute {
            try {
                val user = cloudProvider.signUp(email, password)
                call.resolve(JSObject().put("ok", true).put("email", user.email).put("userId", user.userId))
            } catch (t: Throwable) { call.reject(t.message ?: "Cloud account creation failed.") }
        }
    }

    @PluginMethod
    fun signOutCloud(call: PluginCall) {
        executor.execute {
            runCatching { cloudProvider.signOut() }
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun getCloudStatus(call: PluginCall) {
        executor.execute {
            try {
                val connected = cloudProvider.isSignedIn()
                call.resolve(JSObject().put("ok", true).put("connected", connected).put("email", if (connected) cloudProvider.currentEmail() else ""))
            } catch (t: Throwable) {
                call.resolve(JSObject().put("ok", true).put("connected", false).put("email", "").put("message", t.message ?: "Cloud session unavailable"))
            }
        }
    }

    @PluginMethod
    fun connectGoogleDrive(call: PluginCall) {
        val authClient = BackupEngineProvider.getDriveAuthClient(context)
        if (!authClient.isOAuthConfigured()) {
            call.reject("Google Drive OAuth Client ID is not configured in this build yet. Local backups work offline.")
            return
        }
        val intent = authClient.buildSignInIntent()
        if (intent == null) {
            call.reject("Could not create Google Sign-In request.")
            return
        }
        startActivityForResult(call, intent, "onGoogleSignInResult")
    }

    @ActivityCallback
    private fun onGoogleSignInResult(call: PluginCall?, result: ActivityResult) {
        if (call == null) return
        if (result.resultCode != Activity.RESULT_OK) {
            call.resolve(JSObject().put("ok", false).put("cancelled", true))
            return
        }
        try {
            val task = GoogleSignIn.getSignedInAccountFromIntent(result.data)
            val account = task.result
            val status = engine.driveProvider?.getAuthStatus()
            call.resolve(JSObject().apply {
                put("ok", status?.connected == true)
                put("accountEmail", account?.email ?: status?.accountEmail ?: "")
                put("scopeGranted", status?.scopeGranted == true)
                put("message", status?.message ?: "Connected")
            })
        } catch (t: Throwable) {
            call.reject(t.message ?: "Google Sign-In failed")
        }
    }

    @PluginMethod
    fun disconnectGoogleDrive(call: PluginCall) {
        executor.execute {
            runCatching { engine.driveProvider?.disconnect() }
            call.resolve(JSObject().put("ok", true))
        }
    }

    @PluginMethod
    fun uploadBackupToDrive(call: PluginCall) {
        val backupId = call.getString("backupId") ?: return call.reject("backupId is required")
        executor.execute {
            try {
                val desc = engine.uploadLocalBackupToDrive(backupId)
                call.resolve(JSObject().apply {
                    put("ok", true)
                    put("backup", descriptorToJs(desc))
                })
            } catch (t: Throwable) {
                call.reject(t.message ?: "Drive upload failed")
            }
        }
    }

    private fun descriptorToJs(d: BackupDescriptor): JSObject = JSObject().apply {
        put("backupId", d.backupId)
        put("providerId", d.providerId)
        put("fileName", d.fileName)
        put("createdAt", d.createdAt)
        put("appVersion", d.appVersion)
        put("formatVersion", d.formatVersion)
        put("backupType", d.backupType.wireValue)
        put("baseBackupId", d.baseBackupId ?: "")
        put("parentBackupId", d.parentBackupId ?: "")
        put("sequenceNumber", d.sequenceNumber)
        put("sizeBytes", d.sizeBytes)
        put("encrypted", d.encrypted)
        put("encryptionMode", d.encryptionMode.wireValue)
        put("description", d.description)
        put("moduleCount", d.moduleCount)
        put("recordCount", d.recordCount)
        put("sha256", d.sha256)
        put("remoteId", d.remoteId ?: "")
    }
}
