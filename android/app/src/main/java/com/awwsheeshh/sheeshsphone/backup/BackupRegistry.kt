package com.awwsheeshh.sheeshsphone.backup

/**
 * Central extensible registry of all persistent feature BackupModules.
 * New features register a BackupModule here without rewriting core engine logic.
 */
class BackupRegistry {
    private val modules = linkedMapOf<String, BackupModule>()

    @Synchronized
    fun register(module: BackupModule) {
        require(module.moduleId.isNotBlank()) { "moduleId must not be blank" }
        require(!modules.containsKey(module.moduleId)) {
            "Duplicate BackupModule registration for '${module.moduleId}'"
        }
        modules[module.moduleId] = module
    }

    @Synchronized
    fun unregister(moduleId: String) {
        modules.remove(moduleId)
    }

    @Synchronized
    fun get(moduleId: String): BackupModule? = modules[moduleId]

    @Synchronized
    fun contains(moduleId: String): Boolean = modules.containsKey(moduleId)

    @Synchronized
    fun listModuleIds(): List<String> = modules.keys.toList()

    /**
     * Returns all modules in deterministic restore/export order:
     * dependencies first, then ascending priority, then moduleId.
     */
    @Synchronized
    fun getOrderedModules(filterIds: Set<String>? = null): List<BackupModule> {
        val targetMap = if (filterIds == null) {
            modules.toMap()
        } else {
            val expanded = linkedSetOf<String>()
            fun includeWithDeps(id: String) {
                if (!expanded.add(id)) return
                val mod = modules[id] ?: return
                mod.dependencies.forEach { dep -> includeWithDeps(dep) }
            }
            filterIds.forEach { includeWithDeps(it) }
            modules.filterKeys { it in expanded }
        }

        val result = mutableListOf<BackupModule>()
        val visiting = hashSetOf<String>()
        val visited = hashSetOf<String>()

        fun visit(mod: BackupModule) {
            if (mod.moduleId in visited) return
            require(visiting.add(mod.moduleId)) {
                "Circular dependency detected involving BackupModule '${mod.moduleId}'"
            }
            mod.dependencies
                .mapNotNull { targetMap[it] }
                .sortedWith(compareBy<BackupModule> { it.priority }.thenBy { it.moduleId })
                .forEach { visit(it) }
            visiting.remove(mod.moduleId)
            visited.add(mod.moduleId)
            result.add(mod)
        }

        targetMap.values
            .sortedWith(compareBy<BackupModule> { it.priority }.thenBy { it.moduleId })
            .forEach { visit(it) }

        return result
    }

    /**
     * Audit helper: checks a set of known persistent feature/store IDs against
     * covered feature mappings so unregistered features are caught in tests/CI.
     */
    fun findUncoveredStores(
        discoveredStores: Set<String>,
        coveredStoreMappings: Map<String, String>
    ): List<String> {
        return discoveredStores.filter { store ->
            val mappedModule = coveredStoreMappings[store]
            mappedModule == null || !contains(mappedModule)
        }.sorted()
    }
}
