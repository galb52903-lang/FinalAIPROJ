# Worked example: an interface contract other experts can build against

`POST /api/identify-material`. Owner: ai-material-identification-engineer. Reviewer: security-engineer.

## Request

```http
POST /api/identify-material
Authorization: Bearer <Supabase access token>
Content-Type: application/json

{ "listing_id": "8b0c…", "photo_paths": ["<business_id>/<listing_id>/3f2a….jpg"] }
```

- **`photo_paths`:** 1 to 3 entries. Each must start with the caller's `business_id/listing_id/`, which the function checks.
- **The body is under 2 KB.** No image bytes are sent (Netlify 6 MB limit).

## Responses

| Status | Body | When |
| --- | --- | --- |
| 200 | `{ "draft": {title, category, subtype, quantity, unit, condition, warm_material, description, questions[]}, "status": "draft" \| "pending_review", "lowConfidence": bool }` | Success |
| 400 | `{ "error": "bad_request", "message": "…" }` | Validation failed |
| 401 | `{ "error": "unauthenticated" }` | Missing or invalid token |
| 403 | `{ "error": "forbidden" }` | Suspended account, or not the listing owner |
| 429 | `{ "error": "rate_limited", "resets_at": "…" }` | More than 10 a day (30 if verified), decision 0006 |
| 503 | `{ "error": "ai_unavailable" }` | Claude error, refusal or spend cap. The UI offers "Fill in myself". |

Every response sends `content-type: application/json` and `cache-control: no-store`.

## Guarantees

- **A draft is never published by this call.** If the model sets `hazard:true`, the status is `pending_review`.
- **Idempotent per photo set within 10 minutes:** a cached result, so no second charge.

## Consumers

- **Wren:** copy for each status.
- **qa-engineer:** mocks each status.
- **supabase-data-engineer:** the `ai_usage` table.
- **netlify-engineer:** the function config (sync, 60 s).
