# Adding Nightmare questions (agent / contributor protocol)

Nightmare's questions are **data**, never code. Adding them must not require
touching the engine, the gate or the app, and it must never break a pack that is
already installed on someone's phone.

Read this before you add anything. The schema is
[`docs/schemas/nightmare-pack.schema.json`](schemas/nightmare-pack.schema.json);
a ready-to-copy pack lives at
[`store/question-packs/example-pack.json`](../store/question-packs/example-pack.json)
(it is deliberately **not** in the published manifest, so it never installs itself).

## 1. Know the two paths

| Situation | What to do |
| --- | --- |
| Only new questions or a corrected explanation | New pack version + manifest entry. **No app release.** |
| A new citation/description for an existing pack | Same as above (bump `version`). |
| A new question *type* or a new option control | Engine change, app release. Say so in the PR; do not fake it with an existing type. |

## 2. Required steps

1. **Read the schema.** `docs/schemas/nightmare-pack.schema.json` is the contract.
   `additionalProperties: false` — an unknown field rejects the pack.
2. **Write only supported types:** `single_select`, `multi_select`, `true_false`,
   `assertion_reason`, `match_pairs`, `numerical`, `statement_based`.
3. **Unique ids.** `question.id` must be unique inside the pack; `pack_id` is the
   stable pack identity and must not change when you bump `version`.
4. **Fill every required field:** `id`, `type`, `question`, `explanation`,
   `correct_answers`, plus `options` (or `matches` for `match_pairs`).
5. **Verify the answer.** Marking is literal:
   - `single_select` / `true_false` / `assertion_reason` / `statement_based`:
     exactly one correct option id (`"true"` and `"false"` for true/false).
   - `multi_select`: every correct id, exact set match, order does not matter.
   - `match_pairs`: `"L1=R1"` strings, one per left item, order does not matter.
   - `numerical`: the number as a string; add `"tolerance"` if rounding is fair.
6. **No duplicates.** Reusing an id from another pack is allowed, but reusing one
   *inside* a pack is rejected. Prefer `pack-topic-###` ids.
7. **Preserve existing content.** Append; never rewrite someone else's questions
   in the same edit unless you are fixing a factual mistake — then say why.
8. **Bump the pack `version`** (integer, +1) whenever content changes.
9. **Update the manifest** `store/question-packs/manifest.json`:
   ```json
   {
     "pack_id": "neet-biology-cell",
     "pack_name": "NEET Biology · Cell",
     "version": 3,
     "url": "https://raw.githubusercontent.com/awwsheeshh-ui/Sheesh-s-phone/main/store/question-packs/neet-biology-cell.json",
     "sha256": "<64 lowercase hex characters>"
   }
   ```
   `sha256` is the digest of the **pack file after your edit**:
   `sha256sum store/question-packs/neet-biology-cell.json`.
10. **Run the validation tests:** `npm test` (this includes
    `tests/nightmare-packs.test.js` and `tests/nightmare-core.test.js`) and
    `npm run check`.
11. **Open a question-content-only PR.** Title it
    `Content: <pack> <version>`. No engine, UI, Android or workflow changes in the
    same PR.

## 3. Authoring rules

- **Never invent facts.** If you cannot verify an answer, do not ship the question.
- One idea per question; answers must be unambiguous.
- Write the explanation for someone who got it wrong, in one or two sentences.
- Keep `question` under 600 characters, options under 400, explanation under 800.
- Prefer 4 options; 2–8 are allowed. `multi_select` needs at least two correct
  options to be a real multi-select.
- `subject`, `chapter`, `topic`, `difficulty` are optional but fill them: selection
  filters and future strategies rely on them.
- Do not put images in a pack unless the URL is a stable `https://` address you
  control; the phone may be offline and an image may not load.
- Never put HTML, scripts, JSONPath or any executable string in a pack. The
  validator rejects unknown fields, and the renderers only ever set text.

## 4. Question shapes the gate understands

Write the question the way the paper prints it — plain text is enough. The gate
reads the shape and lays it out; no extra fields are needed and nothing is
rewritten on disk.

| Shape | Write it like | The card shows |
| --- | --- | --- |
| Match the columns | `Match List-I with List-II. List-I A. Family B. Genus List-II I. Sapindales II. Dicotyledonae` | a bordered table, `Column I` / `Column II` headers, lettered and roman keys |
| Column notes | `List - I (Types of Stamens) … List - II (Example) …` | the note under each column heading |
| Codes below | `Column-I: a. Family; b. Order Column-II: (i) Diptera; (ii) Arthropoda` | the same table with the code list under it |
| Assertion / Reason | `Assertion A : … Reason R : …` | one labelled box per statement |
| Statement I / II | `Statement I: … Statement II: …` | one labelled box per statement |
| Lettered set | `Read the following statements: (a) … (b) … (c) …` | a list with the keys on the left |

Layout is presentation only: the words in `question`, `options` and
`explanation` are what a reader sees, character for character. `tests/question-format.test.js`
checks that every shipped question keeps its words, so a shape that is not
understood still renders as one readable paragraph instead of losing text.

## 5. Template

```json
{
  "schema_version": 1,
  "pack_id": "your-pack-id",
  "pack_name": "Your pack",
  "version": 1,
  "minimum_engine_version": "1.0.0",
  "questions": [
    {
      "id": "your-pack-001",
      "type": "single_select",
      "subject": "Biology",
      "chapter": "Cell biology",
      "topic": "Organelles",
      "difficulty": "easy",
      "question": "…?",
      "options": [
        { "id": "A", "text": "…" },
        { "id": "B", "text": "…" },
        { "id": "C", "text": "…" },
        { "id": "D", "text": "…" }
      ],
      "correct_answers": ["B"],
      "explanation": "…",
      "source": "Where the answer comes from",
      "enabled": true
    }
  ]
}
```

## 6. What the tests will catch

- A pack that does not match the schema (unknown field, missing field, bad enum).
- A wrong `correct_answers` value for the type.
- Duplicate question ids.
- A `minimum_engine_version` newer than the engine.
- A manifest entry pointing outside the allow-listed GitHub host, without a
  64-character digest, or at the example template (which must stay unpublished).
- Marking drift between the web engine and the Android bank (the shared fixtures).
