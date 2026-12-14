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
- **Identification runs on Sonnet 5.5** (decision in docs/02). With a ~1.2K-token cached prompt, one photo and a ~400-token answer, a call costs about **one cent**. `examples/identify.test.mjs` checks this estimate.

## Refusals and stop reasons

- **Always check `stop_reason` before reading `content`.**
  - `refusal` (HTTP 200) carries `stop_details.category`.
  - `max_tokens` means the JSON may be cut off. Treat it as an error and offer "Fill in myself".
- **The 5.5 models reject assistant prefill (400).** Use structured outputs instead.
