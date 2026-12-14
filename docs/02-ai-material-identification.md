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
| Thinking and effort | Sonnet 5.5 runs adaptive thinking by default, at default effort `high`. Circlo sets `output_config.effort: "medium"` explicitly. Thinking tokens count against `max_tokens` and are billed as output tokens. See the "Thinking and effort" section of `knowledge/ai-material-identification-engineer/docs/claude-vision.md`. |
| Errors | HTTP 429 for rate or spend limits. Spend-cap 429s carry `error.details.error_code: "enforced_spend_limit_reached"` and no `retry-after`. |

## Output schema (draft)

```json
{
  "type": "object",
  "additionalProperties": false,
  "required": ["category", "subtype", "title", "description", "condition",
               "estimated_quantity", "quantity_unit", "estimated_weight_lbs",
               "hazard_flag", "hazard_reason", "warm_material", "confidence", "questions",
               "uncertain_fields"],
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
    "warm_material": { "type": "string", "enum": ["Steel Cans", "Copper Wire", "Glass", "HDPE", "LDPE", "PET", "Corrugated Containers", "Dimensional Lumber", "Medium-density Fiberboard", "Structural Steel", "Mixed Paper (general)", "Mixed Metals", "Mixed Plastics", "Carpet", "Clay Bricks", "Concrete", "Tires", "Asphalt Shingles", "Drywall", "Fiberglass Insulation", "Vinyl Flooring", "Wood Flooring", "Aluminum Ingot", "PP", "PVC", "none"] },
    "confidence": { "type": "number" },
    "questions": { "type": "array", "items": { "type": "string" } },
    "uncertain_fields": { "type": "array", "items": { "type": "string",
      "enum": ["category", "subtype", "title", "description", "condition", "estimated_quantity",
               "quantity_unit", "estimated_weight_lbs", "warm_material"] } }
  }
}
```

Changes from decision 0012:

- **`warm_material` is an enum:** the 25 WARM v16 material names (the keys of `knowledge/api-integration-expert/examples/warm-v16.json`) plus `"none"` for materials with no factor. The model cannot invent a name.
- **`uncertain_fields`** lists the fields the supplier should check, from a fixed enum of field names. The form highlights them. Hazard fields are not in the list, because a hazard is handled by `hazard_flag`.
- **`hazard_reason` is not returned to the supplier.** It goes to the admin review queue. The supplier sees neutral copy (see `knowledge/software-architect/examples/interface-identify-material.md`).

The function then enforces the rules the schema cannot:

- `confidence` must be between 0 and 1,
- quantities and weights must be greater than 0,
- `warm_material` must be one of the names in the WARM factor file or `none` (the enum already enforces this at the API; the code check guards against a stale enum),
- `uncertain_fields` has no repeated entries.

## Prompt design

- **System prompt.** Circlo's taxonomy, the WARM material list, condition definitions, and the hazard rules from [06-trust-safety-compliance](06-trust-safety-compliance.md). Mark it `cache_control: ephemeral`; it is above the 512-token minimum, so a call within 5 minutes of the last one reads it from the cache. With low traffic most calls are cache **writes**, not reads (see Model choice and cost).
- **Hazard rule in the prompt.** Use the full prohibited list in [06-trust-safety-compliance](06-trust-safety-compliance.md). Set `hazard_flag: true` for anything that looks like chemicals and solvents, drums or containers with unknown contents, batteries, fluorescent lamps and mercury devices, aerosol cans, pesticides, asbestos or suspected asbestos materials (including asbestos-era insulation or tiles), lead-painted materials, treated or painted wood of unknown origin, oily or contaminated materials (including oily rags), medical waste, or electronics. When unsure, flag it.
- **Honesty rule.** Estimates must say "estimated". If the photo cannot show the quantity, set `confidence` low and add a question, for example "How many pallets are there?"

## Low confidence and errors

| Situation | Behaviour |
| --- | --- |
| `confidence` < 0.6 | Show the draft with a yellow note "Please check these details", and show the AI's questions |
| `uncertain_fields` not empty | Highlight those fields in the form |
| `hazard_flag` true | The listing can be saved only as `pending_review`, never published directly. An admin reviews it. |
| `stop_reason: "refusal"` | Check this **before** parsing. A typed failure: the function returns 503 `ai_unavailable` and the UI offers "Fill in myself". It is not "not JSON". |
| `stop_reason: "max_tokens"` | Check this **before** parsing. Same typed failure (503, "Fill in myself"); the user retries or fills in the form by hand |
| Claude returns 429 or 5xx | Show "AI is busy, fill in the form or try again", and the form still works without AI |

## Model choice and cost

**Recommendation:** start with `claude-sonnet-5-5`, and compare it with `claude-haiku-5-5` on 30 labeled test photos before launch. The model ID belongs in an environment variable or config file, not in code.

**Request settings:** `max_tokens: 4000` and `output_config.effort: "medium"`. A limit of 1,000 is too low, because adaptive thinking tokens count against `max_tokens` on Sonnet 5.5 and a long think could cut the JSON off.

**Estimated cost per identification** with Sonnet 5.5, one 1568 × 1176 photo and a 1,200-token system prompt:

- about 2,352 image tokens plus about 300 tokens of user prompt, at $2 per million input tokens: about $0.005,
- the system prompt: a cache **write** costs 1.25× input, **$2.50 per million**, so 1,200 tokens cost about $0.003. A cache read costs $0.10 per million (about $0.0001). With low traffic the 5-minute cache expires between calls, so **most calls are writes**. Do not count on the cache to make the prompt free,
- about 300 output tokens at $10 per million: about $0.003,
- **total about $0.011 (about $0.008 when the cache is hit).**
- **Thinking tokens are extra and not measured here.** They are billed as output ($10 per million) and depend on effort and the photo. Measure `usage.output_tokens` on the 30 labeled test photos before launch and update this estimate. Each 1,000 thinking tokens add about $0.01.

At a limit of 10 identifications per user per day, the worst case is about $0.11 per user per day before thinking tokens. Set a monthly spend limit on the Anthropic workspace as the final backstop.

## Sources

- Vision: https://platform.claude.com/docs/en/build-with-claude/vision
- Structured outputs: https://platform.claude.com/docs/en/build-with-claude/structured-outputs
- Prompt caching: https://platform.claude.com/docs/en/build-with-claude/prompt-caching
- Models overview: https://platform.claude.com/docs/en/about-claude/models/overview
- Messages API: https://platform.claude.com/docs/en/api/messages
- Rate limits: https://platform.claude.com/docs/en/api/rate-limits
- Netlify function limits: https://docs.netlify.com/build/functions/configuration/
- MDN `capture` attribute: https://developer.mozilla.org/en-US/docs/Web/HTML/Reference/Attributes/capture
