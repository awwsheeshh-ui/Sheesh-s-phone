package com.awwsheeshh.sheeshsphone.nightmare

import org.json.JSONArray
import org.json.JSONObject
import org.json.JSONTokener
import java.util.Random

/**
 * Nightmare's question rules: pack validation, answer marking and question
 * choice. Pure Kotlin with no Android types, so it runs in JVM unit tests and
 * matches web/js/nightmare-core.js rule for rule (both are checked against
 * tests/fixtures/nightmare-cases.json).
 *
 * Packs are data only. Nothing here evaluates strings as code, and an invalid
 * pack is rejected before it can reach the store.
 */
object NightmareBank {

    const val SCHEMA_VERSION = 1
    const val ENGINE_VERSION = "1.0.0"

    val TYPES = setOf(
        "single_select", "multi_select", "true_false", "assertion_reason",
        "match_pairs", "numerical", "statement_based"
    )

    private val PACK_ID = Regex("^[a-z0-9][a-z0-9._-]{2,63}$")
    private const val MAX_QUESTIONS = 20000

    /** Result of validating one pack: never throws, always reports. */
    data class Validation(val ok: Boolean, val errors: List<String>, val warnings: List<String>, val pack: JSONObject?)

    private fun str(v: Any?): String = when (v) {
        null, JSONObject.NULL -> ""
        is String -> v.trim()
        else -> v.toString().trim()
    }

    private fun semver(v: String): List<Int>? {
        val m = Regex("^(\\d+)\\.(\\d+)\\.(\\d+)$").find(v) ?: return null
        return m.groupValues.drop(1).map { it.toInt() }
    }

    private fun atLeast(have: String, need: String): Boolean {
        val a = semver(have) ?: return false
        val b = semver(need) ?: return false
        for (i in 0..2) {
            if (a[i] > b[i]) return true
            if (a[i] < b[i]) return false
        }
        return true
    }

    /** True/false questions may omit options; everything else must list them. */
    private fun options(q: JSONObject): List<JSONObject> {
        if (q.optString("type") == "true_false" && !q.has("options")) {
            return listOf(
                JSONObject().put("id", "true").put("text", "True"),
                JSONObject().put("id", "false").put("text", "False")
            )
        }
        val out = mutableListOf<JSONObject>()
        val arr = q.optJSONArray("options") ?: return out
        for (i in 0 until arr.length()) arr.optJSONObject(i)?.let { out.add(it) }
        return out
    }

    private fun checkQuestion(q: JSONObject?, index: Int, seen: MutableSet<String>): List<String> {
        val where = "question ${index + 1}"
        val errors = mutableListOf<String>()
        if (q == null) return listOf("$where: must be an object")
        val id = str(q.opt("id"))
        if (id.isEmpty()) errors.add("$where: missing id")
        else if (!seen.add(id)) errors.add("$where: duplicate question id \"$id\"")
        val typeStr = str(q.opt("type"))
        if (typeStr !in TYPES) errors.add("$where: unsupported type \"$typeStr\"")
        if (str(q.opt("question")).isEmpty()) errors.add("$where: missing question text")
        if (str(q.opt("explanation")).isEmpty()) errors.add("$where: missing explanation")
        val answers = q.optJSONArray("correct_answers")
        if (answers == null || answers.length() == 0) {
            errors.add("$where: missing correct_answers")
            return errors
        }
        val answerList = (0 until answers.length()).map { str(answers.opt(it)) }
        val opts = options(q)
        val ids = opts.map { str(it.opt("id")) }
        if (typeStr != "numerical") {
            if (opts.isEmpty()) errors.add("$where: no options")
            if (opts.any { str(it.opt("id")).isEmpty() || str(it.opt("text")).isEmpty() }) {
                errors.add("$where: every option needs id and text")
            }
            if (ids.toSet().size != ids.size) errors.add("$where: duplicate option ids")
            if (typeStr == "true_false" && q.has("options") && ids.sorted() != listOf("false", "true")) {
                errors.add("$where: true_false options must be exactly the ids \"true\" and \"false\"")
            }
        }
        when (typeStr) {
            "single_select", "true_false", "assertion_reason", "statement_based" -> {
                if (answerList.size != 1) errors.add("$where: needs exactly one correct answer")
                answerList.forEach { if (it !in ids) errors.add("$where: correct answer \"$it\" is not an option") }
            }
            "multi_select" -> {
                answerList.forEach { if (it !in ids) errors.add("$where: correct answer \"$it\" is not an option") }
                if (answerList.toSet().size != answerList.size) errors.add("$where: duplicate correct answers")
            }
            "match_pairs" -> {
                val rights = mutableListOf<String>()
                val m = q.optJSONArray("matches")
                if (m != null) for (i in 0 until m.length()) m.optJSONObject(i)?.let { rights.add(str(it.opt("id"))) }
                if (rights.isEmpty()) errors.add("$where: match_pairs needs a matches list")
                val lefts = mutableSetOf<String>()
                answerList.forEach { pair ->
                    val parts = pair.split("=")
                    val left = str(parts.getOrNull(0))
                    val right = str(parts.getOrNull(1))
                    if (left.isEmpty() || right.isEmpty()) {
                        errors.add("$where: correct answer \"$pair\" must look like \"L=R\"")
                    } else {
                        if (left !in ids) errors.add("$where: unknown left item \"$left\"")
                        if (right !in rights) errors.add("$where: unknown right item \"$right\"")
                        if (!lefts.add(left)) errors.add("$where: left item \"$left\" is matched twice")
                    }
                }
                if (lefts.isNotEmpty() && lefts.size != ids.size) errors.add("$where: every left item needs a match")
            }
            "numerical" -> {
                if (answerList.size != 1) errors.add("$where: needs exactly one correct answer")
                if (answerList.firstOrNull()?.toDoubleOrNull() == null) errors.add("$where: correct answer must be a number")
                if (q.has("tolerance") && (q.optDouble("tolerance", -1.0) < 0.0)) errors.add("$where: tolerance must be zero or positive")
            }
        }
        return errors
    }

    fun validate(raw: JSONObject?): Validation {
        val errors = mutableListOf<String>()
        val warnings = mutableListOf<String>()
        if (raw == null) return Validation(false, listOf("The file is not a question-pack object."), warnings, null)
        if (raw.optInt("schema_version", -1) != SCHEMA_VERSION) {
            errors.add("schema_version must be $SCHEMA_VERSION (found ${raw.opt("schema_version")}).")
        }
        val packId = str(raw.opt("pack_id"))
        if (!PACK_ID.matches(packId)) errors.add("pack_id must be 3-64 lowercase letters, digits, dots, dashes or underscores.")
        if (str(raw.opt("pack_name")).isEmpty()) errors.add("pack_name is required.")
        val version = raw.optInt("version", 0)
        if (version < 1) errors.add("version must be a whole number of 1 or more.")
        val engine = str(raw.opt("minimum_engine_version"))
        if (semver(engine) == null) errors.add("minimum_engine_version must look like \"1.0.0\".")
        else if (!atLeast(ENGINE_VERSION, engine)) {
            errors.add("This pack needs Nightmare $engine or newer; this build is $ENGINE_VERSION.")
        }
        val list = raw.optJSONArray("questions") ?: JSONArray()
        if (list.length() == 0) errors.add("questions must contain at least one question.")
        if (list.length() > MAX_QUESTIONS) errors.add("A pack may contain at most $MAX_QUESTIONS questions.")
        val seen = mutableSetOf<String>()
        for (i in 0 until list.length()) errors.addAll(checkQuestion(list.optJSONObject(i), i, seen))
        if (errors.isEmpty()) {
            val counts = mutableMapOf<String, Int>()
            for (i in 0 until list.length()) {
                val t = str(list.optJSONObject(i)?.opt("type"))
                counts[t] = (counts[t] ?: 0) + 1
            }
            counts.forEach { (type, n) -> if (n < 3) warnings.add("Only $n $type question(s): the same one may come up again.") }
            if (counts.keys.size < 2) warnings.add("This pack only has ${counts.keys.firstOrNull() ?: "one"} questions: a mixed pack is harder to predict.")
        }
        if (errors.isNotEmpty()) return Validation(false, errors, warnings, null)

        val pack = JSONObject()
            .put("schema_version", SCHEMA_VERSION)
            .put("pack_id", packId)
            .put("pack_name", str(raw.opt("pack_name")))
            .put("version", version)
            .put("minimum_engine_version", engine)
            .put("description", str(raw.opt("description")))
            .put("source", str(raw.opt("source")))
            .put("questions", JSONArray().apply {
                for (i in 0 until list.length()) list.optJSONObject(i)?.let { put(normalizeQuestion(it)) }
            })
        return Validation(true, emptyList(), warnings, pack)
    }

    fun normalizeQuestion(q: JSONObject): JSONObject {
        val out = JSONObject()
            .put("id", str(q.opt("id")))
            .put("type", str(q.opt("type")))
            .put("subject", str(q.opt("subject")))
            .put("chapter", str(q.opt("chapter")))
            .put("topic", str(q.opt("topic")))
            .put("difficulty", str(q.opt("difficulty")).ifEmpty { "medium" })
            .put("question", str(q.opt("question")))
            .put("explanation", str(q.opt("explanation")))
            .put("enabled", q.optBoolean("enabled", true))
        val answers = JSONArray()
        q.optJSONArray("correct_answers")?.let { for (i in 0 until it.length()) answers.put(str(it.opt(i))) }
        out.put("correct_answers", answers)
        if (q.has("options")) out.put("options", JSONArray().apply { options(q).forEach { put(it) } })
        else if (str(q.opt("type")) == "true_false") out.put("options", JSONArray().apply { options(q).forEach { put(it) } })
        q.optJSONArray("matches")?.let { m -> out.put("matches", JSONArray().apply { for (i in 0 until m.length()) m.optJSONObject(i)?.let { put(it) } }) }
        q.optJSONArray("statements")?.let { m -> out.put("statements", JSONArray().apply { for (i in 0 until m.length()) m.optJSONObject(i)?.let { put(it) } }) }
        if (q.has("tolerance")) out.put("tolerance", q.optDouble("tolerance", 0.0))
        if (str(q.opt("source")).isNotEmpty()) out.put("source", str(q.opt("source")))
        return out
    }

    /* ------------------------------------------------------------ marking --- */

    /** Decodes the JSON.stringify payload sent by the WebView bridge. In particular,
     * a selected option id such as `"B"` must become the string `B`, not the
     * literal JSON text including its quote characters. */
    fun parseSubmittedAnswer(raw: String): Any? {
        val text = raw.trim()
        return try {
            val tokener = JSONTokener(text)
            val value = tokener.nextValue()
            if (tokener.nextClean() == '\u0000') value else JSONObject().put("value", text)
        } catch (_: Exception) {
            JSONObject().put("value", text)
        }
    }

    private fun answerStrings(answer: Any?): List<String> = when (answer) {
        null, JSONObject.NULL -> emptyList()
        is JSONArray -> (0 until answer.length()).map { str(answer.opt(it)) }
        is Collection<*> -> answer.map { str(it) }
        else -> listOf(str(answer))
    }

    /**
     * @param answer a JSONArray for multi_select / match_pairs, a JSONObject with
     *               {"value": …} or a plain value for the single-answer types.
     */
    fun evaluate(question: JSONObject, answer: Any?): JSONObject {
        val type = str(question.opt("type"))
        val expected = answerStrings(question.optJSONArray("correct_answers"))
        var correct = false
        var given = ""

        if (type == "multi_select" || type == "match_pairs") {
            val list = answerStrings(answer)
            given = list.sorted().joinToString(", ")
            correct = list.size == expected.size && list.sorted() == expected.sorted()
        } else if (type == "numerical") {
            val raw = when (answer) {
                is JSONObject -> str(answer.opt("value"))
                else -> str(answer)
            }
            val value = raw.toDoubleOrNull()
            val want = expected.firstOrNull()?.toDoubleOrNull()
            val tolerance = kotlin.math.abs(question.optDouble("tolerance", 0.0))
            given = raw
            correct = value != null && want != null && kotlin.math.abs(value - want) <= tolerance
        } else {
            given = when (answer) {
                is JSONObject -> str(answer.opt("value"))
                else -> str(answer)
            }
            correct = expected.size == 1 && given == expected.first()
        }

        return JSONObject()
            .put("correct", correct)
            .put("given", given)
            .put("expected", expected.sorted().joinToString(", "))
            .put("expectedText", expectedText(question))
            .put("explanation", str(question.opt("explanation")))
    }

    /** The answer as the reader should see it, for the feedback card. */
    fun expectedText(question: JSONObject): String {
        val type = str(question.opt("type"))
        val expected = answerStrings(question.optJSONArray("correct_answers"))
        val opts = options(question)
        val text = { id: String ->
            opts.firstOrNull { str(it.opt("id")) == id }?.let { str(it.opt("text")) }
                ?: (question.optJSONArray("matches")?.let { m ->
                    (0 until m.length()).mapNotNull { m.optJSONObject(it) }.firstOrNull { str(it.opt("id")) == id }
                        ?.let { str(it.opt("text")) }
                }) ?: id
        }
        return when (type) {
            "match_pairs" -> expected.joinToString("; ") { pair ->
                val parts = pair.split("=")
                val left = str(parts.getOrNull(0))
                val right = str(parts.getOrNull(1))
                (opts.firstOrNull { str(it.opt("id")) == left }?.let { str(it.opt("text")) } ?: left) + " → " + text(right)
            }
            "numerical" -> expected.joinToString(" / ")
            else -> expected.joinToString(" + ") { text(it) }
        }
    }

    /* ---------------------------------------------------------- selection --- */

    fun activeQuestions(packs: List<JSONObject>): List<JSONObject> {
        val out = mutableListOf<JSONObject>()
        packs.filter { it.optBoolean("enabled", true) }.forEach { pack ->
            val questions = pack.optJSONArray("questions") ?: return@forEach
            for (i in 0 until questions.length()) {
                val q = questions.optJSONObject(i) ?: continue
                if (!q.optBoolean("enabled", true)) continue
                out.add(JSONObject(q.toString()).put("pack_id", pack.optString("pack_id")))
            }
        }
        return out
    }

    /**
     * Chooses a question, never repeating anything in [recent] while alternatives
     * exist. Falls back to the whole set when the history covers it.
     */
    fun select(
        questions: List<JSONObject>,
        recent: Set<String> = emptySet(),
        subject: String = "",
        chapter: String = "",
        difficulty: String = "",
        random: Random = Random()
    ): JSONObject? {
        val pool = questions.filter { it.optBoolean("enabled", true) }
        val filtered = pool.filter { q ->
            (subject.isEmpty() || str(q.opt("subject")) == subject) &&
                (chapter.isEmpty() || str(q.opt("chapter")) == chapter) &&
                (difficulty.isEmpty() || str(q.opt("difficulty")) == difficulty)
        }
        if (filtered.isEmpty()) return null
        val fresh = filtered.filter { str(it.opt("id")) !in recent }
        val list = if (fresh.isNotEmpty()) fresh else filtered
        return list[random.nextInt(list.size)]
    }
}
