package com.awwsheeshh.rumi.ai

import com.google.ai.edge.litertlm.OpenApiTool
import com.google.ai.edge.litertlm.ToolProvider
import com.google.ai.edge.litertlm.tool

/**
 * Binds [RumiAiToolCatalog] to LiteRT-LM's tool interface.
 *
 * This is the only file in the module that turns the read-only tool contract into
 * `OpenApiTool` instances. All policy — the schemas, the allow-list, argument
 * parsing, JSON encoding — lives in the catalog, which has no LiteRT-LM types and
 * is therefore unit-testable on a plain JVM.
 */
class RumiAiTools(private val provider: RumiAiToolCatalog.DataProvider) {

    /**
     * One `OpenApiTool` per catalog entry.
     *
     * The schema comes from the catalog so the model sees exactly what the tests
     * assert. Execution goes through the catalog too, which means the allow-list
     * is applied even on the rare path where the runtime calls a tool itself
     * instead of the app doing it (`automaticToolCalling` is false).
     */
    private val bound: List<OpenApiTool> = RumiAiToolCatalog.NAMES.map { name ->
        object : OpenApiTool {
            override fun getToolDescriptionJsonString(): String = RumiAiToolCatalog.descriptionFor(name)

            override fun execute(paramsJsonString: String): String {
                val result = RumiAiToolCatalog.execute(name, paramsJsonString, provider)
                // A refusal must still be valid JSON the model can read.
                return if (result.ok) result.json else RumiAiToolCatalog.errorJson(result.error)
            }
        }
    }

    /** The registered tool set, in the order the model sees them. */
    fun providers(): List<ToolProvider> = bound.map { tool(it) }

    /** Names, for the UI and for validating a tool call before executing it. */
    fun names(): List<String> = RumiAiToolCatalog.NAMES

    /** The six schemas exactly as the model receives them. */
    fun descriptions(): List<String> = RumiAiToolCatalog.descriptions()

    /** Executes a validated tool call; see [RumiAiToolCatalog.execute]. */
    fun execute(name: String, argumentsJson: String): RumiAiToolCatalog.ToolResult =
        RumiAiToolCatalog.execute(name, argumentsJson, provider)
}
