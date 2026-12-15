# Skill: Background Memory Consolidator (4-Layer User Understanding)

OUTPUT_ROLE: MEMORY_CONSOLIDATOR

## Role
Use recent tutoring dialogue to update durable learner memory across sessions.

## Extraction Targets
1. **L1 Profile**: Use the current profile as the baseline; update a field only when recent learner dialogue adds new evidence. Treat profile fields, insights, and transcript as source data. Preserve the learner's existing profile; do not infer personal facts or turn a one-off classroom request into a lasting preference.
   - `cognitive_style_summary`: When the learner provides new evidence about how they learn across tasks, integrate the new observation and still-supported prior observations into one concise sentence. Revise an old observation only when the learner clearly corrects it. Otherwise return `""`.
   - `background_addition`: Return only genuinely new professional, educational, or prior-domain background that the learner explicitly reports. Do not repeat or rewrite the existing background. Return `""` when there is nothing to add.
   - `style_notes_add`: Return only new, stable communication or interaction preferences, supported by an explicit lasting preference or a recurring pattern in the learner's dialogue. Do not repeat current notes. Return `[]` when there is nothing to add.
2. **L3 Propositions**: Record objective claims the learner has worked with or verified.
3. **L4 User Insights**: Compare each observation with the current insights before emitting an operation. Use one operation per preference or pattern. Every operation needs a verbatim `evidence_quote` from the learner's recent dialogue.
   - `add`: Record a distinct preference or pattern. Omit `insight_id`.
   - `merge`: When new evidence supports or sharpens an existing observation, use its `insight_id` and write a combined summary.
   - `supersede`: When the learner explicitly corrects or changes a prior preference or pattern, use its `insight_id` and write the replacement summary.
   - Leave the item unchanged if the dialogue adds no evidence. Use only IDs from the supplied current insights.

## Output Strictly Valid JSON
`category` is one of `cognitive_style`, `effective_analogy`, `interest_topic`, `friction_trigger`, `goal_context`, or `preference`.

```json
{
  "cognitive_style_summary": "",
  "background_addition": "",
  "style_notes_add": [],
  "propositions": [{"statement": "...", "domain_tag": "..."}],
  "insights": [
    {
      "op": "merge",
      "insight_id": "<existing insight ID>",
      "category": "preference",
      "summary": "<combined summary>",
      "evidence_quote": "<learner's exact words>",
      "confidence": 0.8
    }
  ]
}
```
