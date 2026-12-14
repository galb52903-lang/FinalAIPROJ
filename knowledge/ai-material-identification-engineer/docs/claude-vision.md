# Claude vision: images in, sizes, cost

> Sources: https://platform.claude.com/docs/en/build-with-claude/vision · https://platform.claude.com/docs/en/about-claude/models/overview · checked against the Claude API reference bundled with Claude Code (models table cached 2026-11-03) · Retrieved 2026-12-14

## Sending an image

An image is a content block in the user message, placed **before** the text that asks about it:

```js
{ type: 'image', source: { type: 'url', url: signedUrl } }                         // Circlo: Supabase signed URL
{ type: 'image', source: { type: 'base64', media_type: 'image/jpeg', data: b64 } }  // alternative
```

- **Circlo uses `url` sources with short-lived Supabase signed URLs,** so photos never pass through the Netlify function's 6 MB payload limit.
- **Per-image limits:** 10 MB and 8000 px per side. Resize in the browser long before reaching them.

## Size and token cost

- **Tokens per image = `ceil(width/28) × ceil(height/28)`.**
- **Two resize tiers:**

| Tier | Models | Max long edge | Max visual tokens |
| --- | --- | --- | --- |
| High-resolution | Claude 4.7 and later (includes all 5.x models Circlo uses) | 2576 px | 4784 |
| Standard | Older models | 1568 px | 1568 |

- **Claude downsizes larger images** to the biggest aspect-preserving size within both limits.
- **Circlo resizes to 1568 px on the long edge in the browser.** This is a deliberate choice for cost and storage, not a model limit.
  - A 1568 × 1176 photo costs 56 × 42 = **2,352 tokens**.
  - The high-resolution tier would allow more detail. Raise the size only if identification quality needs it.
- **Coordinates:** if you ever ask for bounding boxes, they refer to the resized image.

## Models and prices (per million tokens, input / output)

| Model | ID | Price |
| --- | --- | --- |
| Claude Haiku 5.5 | `claude-haiku-5-5` | $0.10 / $0.50 (prompts ≤100K tokens) |
| Claude Sonnet 5.5 | `claude-sonnet-5-5` | $2 / $10 |
| Claude Opus 5.5 | `claude-opus-5-5` | $4 / $20 |

- **All three have a 1M-token context.**
- **Use only these exact IDs.** Never append a date.
- **Identification runs on Sonnet 5.5** (decision in docs/02). With a ~1.2K-token system prompt, one photo and a ~300-token answer, a call costs about **one cent** (about $0.011 when the prompt cache is written, $0.008 when it is read). `examples/identify.test.mjs` checks this estimate.
- **Do not say the cached prompt "adds almost nothing".** A cache write costs 1.25× input ($2.50 per million on Sonnet 5.5). The cache lives 5 minutes, so with low traffic most calls are writes. Only a call within 5 minutes of the last one reads at $0.10 per million.
- **The estimate leaves out thinking tokens** (see the next section). They are billed as output and are extra.

## Thinking and effort

> Source: Claude API docs (https://platform.claude.com/docs/en/build-with-claude/adaptive-thinking and the effort page) and the Claude API reference bundled with Claude Code · Retrieved 2026-12-14

- **Sonnet 5.5 runs adaptive thinking by default.** The model decides how much to think. The default effort is `high`.
- **Set effort explicitly.** Circlo sends `output_config: { effort: 'medium', format: {...} }`, because identification does not need deep reasoning and thinking is billed.
- **Thinking cannot be turned off with `thinking: { type: 'disabled' }`.** That returns 400 on this model. To think less, lower the effort, or use `between_tools` thinking where tools are involved.
- **Thinking tokens count toward `max_tokens`** and are **billed as output tokens** ($10 per million on Sonnet 5.5). So `max_tokens: 1000` is too low: a long think can use it all and cut the JSON off with `stop_reason: 'max_tokens'`. Circlo uses **4000**.
- **`content` can hold `thinking` blocks before the `text` block.** Read the JSON from the `text` block, never from `content[0]`.
- **Cost:** thinking is extra to the estimate in `examples/identify.mjs`. Measure `usage.output_tokens` on real photos before launch.

## Refusals and stop reasons

- **Always check `stop_reason` before reading `content`.**
  - `refusal` (HTTP 200) carries `stop_details.category`. `validateResponse` returns a typed failure (`kind: 'refusal'`, HTTP 503, "Fill in myself"). It is **not** a "not JSON" error.
  - `max_tokens` means the JSON may be cut off. `validateResponse` returns a typed failure (`kind: 'max_tokens'`, HTTP 503, "Fill in myself").
- **The 5.5 models reject assistant prefill (400).** Use structured outputs instead.
