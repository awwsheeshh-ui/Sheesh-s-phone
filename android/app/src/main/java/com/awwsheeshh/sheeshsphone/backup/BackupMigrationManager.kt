package com.awwsheeshh.sheeshsphone.backup

/**
 * Single sequential schema upgrade step: fromVersion -> fromVersion + 1.
 */
interface BackupSchemaMigrationStep {
    val moduleId: String
    val fromSchemaVersion: Int
    val toSchemaVersion: Int
    val description: String

    fun migrate(payload: BackupModulePayload): BackupModulePayload
}

/**
 * Executes deterministic, non-destructive sequential schema migrations
 * across historical backup versions (e.g. V1 -> V2 -> V3).
 */
class BackupMigrationManager {
    private val steps = linkedMapOf<String, MutableMap<Int, BackupSchemaMigrationStep>>()

    @Synchronized
    fun registerStep(step: BackupSchemaMigrationStep) {
        require(step.toSchemaVersion == step.fromSchemaVersion + 1) {
            "Schema migration step must advance sequentially by +1 (${step.fromSchemaVersion} -> ${step.toSchemaVersion})"
        }
        val byFrom = steps.getOrPut(step.moduleId) { linkedMapOf() }
        byFrom[step.fromSchemaVersion] = step
    }

    fun migrateToTarget(
        module: BackupModule,
        payload: BackupModulePayload
    ): BackupMigrationResult {
        val startSchema = payload.schemaVersion
        val targetSchema = module.schemaVersion

        if (startSchema == targetSchema) {
            return BackupMigrationResult(
                success = true,
                payload = payload,
                fromSchemaVersion = startSchema,
                toSchemaVersion = targetSchema
            )
        }

        if (startSchema > targetSchema) {
            return BackupMigrationResult(
                success = false,
                payload = payload,
                fromSchemaVersion = startSchema,
                toSchemaVersion = targetSchema,
                error = "Module '${module.moduleId}' payload schema v$startSchema is newer than supported schema v$targetSchema."
            )
        }

        // First try registered sequential steps; if a gap exists, delegate that span to module.migratePayload
        var current = payload
        val applied = mutableListOf<String>()
        var cursor = startSchema
        val moduleSteps = steps[module.moduleId]

        while (cursor < targetSchema) {
            val step = moduleSteps?.get(cursor)
            if (step != null) {
                current = try {
                    step.migrate(current).copy(schemaVersion = step.toSchemaVersion)
                } catch (t: Throwable) {
                    return BackupMigrationResult(
                        success = false,
                        payload = payload,
                        fromSchemaVersion = startSchema,
                        toSchemaVersion = targetSchema,
                        stepsApplied = applied,
                        error = "Migration step ${module.moduleId} v$cursor->v${cursor + 1} failed: ${t.message}"
                    )
                }
                applied.add("v$cursor->v${step.toSchemaVersion}: ${step.description}")
                cursor = step.toSchemaVersion
            } else {
                val modResult = module.migratePayload(current, cursor, targetSchema)
                if (!modResult.success) {
                    return modResult.copy(
                        fromSchemaVersion = startSchema,
                        toSchemaVersion = targetSchema,
                        stepsApplied = applied + modResult.stepsApplied
                    )
                }
                current = modResult.payload.copy(schemaVersion = targetSchema)
                applied.addAll(modResult.stepsApplied.ifEmpty { listOf("v$cursor->v$targetSchema: module handler") })
                cursor = targetSchema
            }
        }

        return BackupMigrationResult(
            success = true,
            payload = current,
            fromSchemaVersion = startSchema,
            toSchemaVersion = targetSchema,
            stepsApplied = applied
        )
    }
}
