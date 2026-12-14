---
name: claude-api
description: "Call the Claude API correctly from Netlify Functions: models, vision, streaming, tool use, prompt caching and errors. Use for any code that calls Claude."
---

# Claude api

## Facts (platform.claude.com docs, read 2026-12-14)

- **Request.** `POST https://api.anthropic.com/v1/messages` with headers `x-api-key` and `anthropic-version`. Use the official SDK (`@anthropic-ai/sdk`), which sets both. The key comes only from `process.env.ANTHROPIC_API_KEY`.
- **Models.**

  | Model ID | Price per million tokens (input / output) |
  | --- | --- |
  | `claude-opus-5-5` | $4 / $20 |
  | `claude-sonnet-5-5` | $2 / $10 |
  | `claude-haiku-5-5` | from $0.10 / $0.50 |
  | `claude-fable-5-2` | $8 / $40 |

  All have a 1M-token context window. Keep model IDs in config, not scattered through code.
- **Vision.**
  - Formats: JPEG, PNG, GIF, WebP.
  - Limits: 10 MB per image, 8000 × 8000 px.
  - Recommended size: about 1568 px on the long edge.
  - Tokens per image: ⌈w/28⌉ × ⌈h/28⌉.
  - Sources: `base64`, `url` or `file`.
- **Structured output.**
  - Request it with `output_config: {format: {type: "json_schema", schema}}`.
  - `additionalProperties: false` is required.
  - Numeric and length constraints are not supported, so check them in code.
  - Treat `stop_reason: "max_tokens"` as a failure.
- **Streaming.** Set `stream: true` to get server-sent events: `message_start`, `content_block_start`, `content_block_delta` (`text_delta`, `input_json_delta`), `content_block_stop`, `message_delta`, `message_stop`, `ping` and `error`.
- **Tool use.**
  - Define tools with `name`, `description` and `input_schema` (add `strict: true` for strict validation).
  - Claude replies with `stop_reason: "tool_use"` and `tool_use` blocks.
  - Answer with `tool_result` blocks in a user message.
- **Prompt caching.**
  - Mark the block with `cache_control: {type: "ephemeral"}`; the TTL is 5 minutes, or `ttl: "1h"`.
  - The minimum is 512 tokens on the 5.5 models.
  - Up to 4 breakpoints per request.
- **Errors.**
  - 429 means a rate limit (honor `retry-after`) or a spend cap (`error.details.error_code: "enforced_spend_limit_reached"`, with no retry-after).
  - On 5xx, retry once with backoff, then fail gracefully.

## Rules

- Never call Claude from the browser.
- Always set `max_tokens`, and keep calls within Netlify's 60 s limit.
- Log token usage per call (input, output, cache read) for cost tracking.
