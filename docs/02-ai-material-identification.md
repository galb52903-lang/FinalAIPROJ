# 2. AI material identification

A supplier takes one to three photos and adds an optional sentence. A Netlify Function sends them to the Claude API with a fixed output schema and returns a draft listing. **The supplier must confirm or edit every field before publishing.** The AI only drafts the listing; it never publishes one.

Retrieved 2026-12-14 from the Claude API docs (platform.claude.com; docs.claude.com redirects there).

## Flow

1. **Browser.** The user takes or picks a photo with `<input type="file" accept="image/*" capture="environment">`. The browser resizes it to at most 1568 px on the long edge as a JPEG (about 0.3 to 1 MB) and uploads it to the private Supabase Storage bucket.
2. **Browser to function.** The browser calls `POST /api/identify-material` with the storage paths and the user's Supabase access token.
3. **Function checks.** The function verifies the token, checks that the photos belong to the user's business, and checks the daily AI limit (see [06-trust-safety-compliance](06-trust-safety-compliance.md)).
4. **Function to Claude.** The function reads the images with a signed URL and sends them to Claude, either as `url` image sources or base64-encoded, with the schema below.
5. **Result.** The function validates the JSON (types, ranges and allowed values), records usage, and returns the draft. Low-confidence fields are highlighted for the user.

Sending photos through Storage, not in the function request body, avoids Netlify's payload limit. Netlify allows 6 MB per buffered request, and base64 encoding cuts that to about 4.5 MB of binary data.

## Claude API facts that shape this

| Fact | Value |
| --- | --- |
| Endpoint | `POST https://api.anthropic.com/v1/messages` with headers `x-api-key` and `anthropic-version`. Use the official SDK, which sets both. |
| Image formats | JPEG, PNG, GIF (first frame only), WebP |
| Max image size (Claude API) | 10 MB per image, 8000 × 8000 px. A stricter size limit applies above 20 images per request; keeping images at or under 3,000 px avoids it. |
| Recommended size | About 1568 px on the long edge for standard models. Claude 4.7 and later, including the 5.5 models, use a high-resolution tier of up to 2576 px and 4,784 image tokens. Circlo keeps 1568 px to control cost and storage. |
| Image token cost | `⌈width/28⌉ × ⌈height/28⌉` tokens. For 1568 × 1176 that is 56 × 42 = 2,352 tokens. |
| Image sources | `base64`, `url`, or `file` (Files API) |
| Structured output | `output_config: { format: { type: "json_schema", schema: {...} } }`. The answer is a text block holding JSON that matches the schema. No beta header is needed. |
| Schema limits | `additionalProperties: false` is required. Numeric and string-length constraints are not supported, so check ranges in code. Array `minItems` may only be 0 or 1. |
| Prompt caching | `cache_control: {type: "ephemeral"}`, 5-minute default TTL. The minimum cacheable prompt is 512 tokens on Opus 5.5, Sonnet 5.5 and Haiku 5.5. |
| Models (API IDs) | `claude-opus-5-5` ($4 / $20 per million input/output tokens), `claude-sonnet-5-5` ($2 / $10), `claude-haiku-5-5` (from $0.10 / $0.50), `claude-fable-5-2` ($8 / $40). All have a 1M-token context window. |
| Errors | HTTP 429 for rate or spend limits. Spend-cap 429s carry `error.details.error_code: "enforced_spend_limit_reached"` and no `retry-after`. |

## Output schema (draft)

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["category", "subtype", "title", "description", "condition",
               "estimated_quantity", "quantity_unit", "estimated_weight_lbs",
               "hazard_flag", "hazard_reason", "warm_material", "confidence", "questions"],
  "properties": {
    "category": { "type": "string", "enum": ["wood", "metal", "plastic", "paper_cardboard", "construction", "other"] },
    "subtype": { "type": "string" },
    "title": { "type": "string" },
    "description": { "type": "string" },
    "condition": { "type": "string", "enum": ["new", "like_new", "used_good", "used_fair", "scrap"] },
    "estimated_quantity": { "type": "number" },
    "quantity_unit": { "type": "string", "enum": ["pieces", "pallets", "lbs", "short_tons", "cubic_yards", "linear_ft", "sq_ft"] },
    "estimated_weight_lbs": { "type": "number" },
    "hazard_flag": { "type": "boolean" },
    "hazard_reason": { "type": "string" },
    "warm_material": { "type": "string" },
    "confidence": { "type": "number" },
    "questions": { "type": "array", "items": { "type": "string" } }
  }
}
```

The function then enforces the rules the schema cannot:

- `confidence` must be between 0 and 1,
- quantities and weights must be greater than 0,
- `warm_material` must be one of the names in the WARM factor file.

## Prompt design

- **System prompt.** Circlo's taxonomy, the WARM material list, condition definitions, and the hazard rules from [06-trust-safety-compliance](06-trust-safety-compliance.md). Mark it `cache_control: ephemeral`; it is above the 512-token minimum, so repeated calls read it from the cache.
- **Hazard rule in the prompt.** Set `hazard_flag: true` for anything that looks like chemicals, drums or containers with unknown contents, batteries, fluorescent lamps, aerosol cans, asbestos-era insulation or tiles, treated or painted wood of unknown origin, oily rags, or electronics with mercury. When unsure, flag it.
- **Honesty rule.** Estimates must say "estimated". If the photo cannot show the quantity, set `confidence` low and add a question, for example "How many pallets are there?"

## Low confidence and errors

| Situation | Behaviour |
| --- | --- |
| `confidence` < 0.6 | Show the draft with a yellow note "Please check these details", and show the AI's questions |
| `hazard_flag` true | The listing can be saved only as `pending_review`, never published directly. An admin reviews it. |
| `stop_reason: "max_tokens"` | Treat as a failure; the user retries or fills in the form by hand |
| Claude returns 429 or 5xx | Show "AI is busy, fill in the form or try again", and the form still works without AI |

## Model choice and cost

**Recommendation:** start with `claude-sonnet-5-5`, and compare it with `claude-haiku-5-5` on 30 labeled test photos before launch. The model ID belongs in an environment variable or config file, not in code.

**Estimated cost per identification** with Sonnet 5.5 and one 1568 × 1176 photo:

- about 2,352 image tokens plus about 300 tokens of user prompt, at $2 per million input tokens: about $0.005,
- the cached system prompt adds almost nothing,
- about 300 output tokens at $10 per million: about $0.003,
- **total about $0.01.**

At a limit of 10 identifications per user per day, the worst case is about $0.10 per user per day. Set a monthly spend limit on the Anthropic workspace as the final backstop.

## Sources

- Vision: https://platform.claude.com/docs/en/build-with-claude/vision
- Structured outputs: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- Prompt caching: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- Models overview: https://platform.claude.com/docs/en/about-claude/models/overview
- Messages API: https://platform.claude.com/docs/en/api/messages
- Rate limits: https://platform.claude.com/docs/en/api/rate-limits
- Netlify function limits: https://docs.netlify.com/build/functions/configuration/
- MDN `capture` attribute: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture
