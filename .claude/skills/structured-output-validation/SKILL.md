---
name: structured-output-validation
description: "Design JSON schemas for Claude structured outputs and validate results in code. Use for AI identification, agent proposals and any machine-read model output."
---

# Structured output validation

## Steps

1. Write the schema:
   - `type: object`,
   - `additionalProperties: false` at every object level,
   - list every property in `required`,
   - use `enum` for closed sets.
2. Do not rely on `minimum`, `maxLength` and the like, because structured outputs do not support numeric or length constraints. Array `minItems` may only be 0 or 1.
3. Before parsing, check `stop_reason`: `refusal` and `max_tokens` are typed failures, not "not JSON". Adaptive thinking tokens count against `max_tokens`, so leave room (Circlo uses 4000).
4. After parsing, check in code:
   - ranges (for example confidence 0 to 1, quantity > 0),
   - cross-field rules (`hazard_flag` true needs a `hazard_reason`),
   - lookups (the `warm_material` value exists in data/warm-v16.json).
5. On any failure, return a typed error. Never pass unvalidated model output to the database or GitHub.

## Test

Keep fixtures of a valid response, a response with each kind of invalid field, a `refusal`, and a `max_tokens` cut-off, plus a unit test for each.
