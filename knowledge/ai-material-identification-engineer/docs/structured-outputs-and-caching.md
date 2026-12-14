# Structured outputs and prompt caching

> Sources: https://platform.claude.com/docs/en/build-with-claude/structured-outputs · https://platform.claude.com/docs/en/build-with-claude/prompt-caching · checked against the Claude API reference bundled with Claude Code · Retrieved 2026-12-14

## Structured outputs (JSON outputs)

```js
output_config: { format: { type: 'json_schema', schema: LISTING_SCHEMA } }
```

- **Supported on every model Circlo uses.** The old top-level `output_format` parameter is deprecated.
- **Schema features that work:**
  - types object, array, string, integer, number, boolean, null;
  - `enum`, `const`, `anyOf`, `allOf`, `$ref`;
  - string formats such as `date-time`, `email`, `uri`, `uuid`;
  - `additionalProperties: false`, which is **required on every object**.
- **Not supported:** recursive schemas; `minimum`, `maximum`, `multipleOf`; `minLength`, `maxLength`; complex array constraints.
  - **So the schema guarantees shape, not ranges.** Circlo validates ranges in code: `confidence` between 0 and 1, `quantity` above 0, and `warm_material` in the WARM list. See `validateResponse` in `examples/identify.mjs`.
- **A new schema has a one-time compile cost.** It is then cached for 24 h, so keep the schema constant.
- **Strict tool use** (`strict: true` on a tool) is the tool-input equivalent. Forced `tool_choice` (`any`/`tool`) returns 400 on Opus 5.5 and Sonnet 5.5, so use `auto` plus `strict`, or JSON outputs.
- **Model output is untrusted input** (OWASP LLM). A hazard flag from the model can only make a listing *stricter* (`pending_review`). The model can never publish anything.

## Prompt caching

- **Caching matches a prefix.** Order: `tools`, then `system`, then `messages`. Any byte change invalidates everything after it, so keep the system prompt frozen (no dates or IDs in it).
- **Mark the end of the stable part** with `cache_control: { type: 'ephemeral' }` (5-minute TTL) or `{ type: 'ephemeral', ttl: '1h' }`. A request has at most 4 breakpoints.
- **Minimum cacheable prefix is 512 tokens on the 5.5 models.** A shorter prefix silently does not cache, and `cache_creation_input_tokens` stays 0.
- **Prices:**
  - Writing costs 1.25× (5 min) or 2× (1 h).
  - Reads cost about 0.1× of input, or **0.05× on Opus 5.5 and Sonnet 5.5** ($0.20 and $0.10 per million).
  - A read refreshes the TTL.
- **Verify** with `usage.cache_read_input_tokens` > 0 on the second request.

## Errors

| Status | Type | Circlo handling |
| --- | --- | --- |
| 429 | `rate_limit_error` | The SDK retries twice. If it persists, show "AI is busy right now". If `error.details.error_code` is `enforced_spend_limit_reached`, the monthly spend cap was hit: tell the admin and use manual entry. |
| 529 | `overloaded_error` | Same message as 429 |
| 413 | `request_too_large` | Should not happen with resized URL images; log it |
