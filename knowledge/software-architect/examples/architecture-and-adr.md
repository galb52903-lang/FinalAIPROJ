# Worked example: request path and a proposed ADR

## A. One request, end to end: "Identify with AI"

```
Phone (PWA)
 1. resize photo to <=1568 px JPEG (stays under Netlify's 6 MB / ~4.5 MB binary limit)
 2. supabase.storage.from('listing-photos').upload('<business_id>/<listing_id>/1.jpg')  -- RLS: own folder only
 3. POST /api/identify-material  {listing_id, photo_paths}  Authorization: Bearer <access token>
Netlify Function identify-material (60 s limit)
 4. auth guard: getClaims(token) -> role from profiles -> ai_usage +1 (<=10/day)        -- 401/403/429
 5. create signed URLs for the photos (valid a few minutes)
 6. Claude Messages API: cached system prompt + image url blocks + output_config json_schema
 7. validate JSON (ranges, WARM name), hazard -> status pending_review
 8. return {draft, status, lowConfidence}
Phone
 9. user edits and confirms; supabase.from('listings').update(...)                       -- RLS: own business
```

**Why this shape:**

- Photos never pass through the function, so the payload limits don't matter.
- The browser never sees the Anthropic key.
- Every write is checked twice: by the function's guard and by RLS.

## B. Example ADR (format only; this one is NOT accepted)

```markdown
# 0010. Serve published listing photos through signed URLs, not a public bucket

- **Status:** proposed
- **Date:** 2026-12-14
- **Research:** docs/04-architecture.md (Storage)

## Decision
Keep `listing-photos` private. The `listings` API returns signed URLs valid for 1 hour for
photos of published listings only.

## Why
Supabase: a public bucket serves every file to anyone with its path, whatever policies you
write, so drafts and pending (possibly hazardous) listings would leak.

## Consequences
The service worker may cache a photo only until its URL expires. One extra Storage call per
listing page (batched with createSignedUrls).
```

## C. Limits to design against (from docs/04)

| Limit | Value |
| --- | --- |
| Synchronous function | 60 s |
| Streaming function | 60 s, 20 MB response |
| Background function | 15 min, 256 KB request payload |
| Scheduled function | 30 s |
| Buffered payload | 6 MB |
| Netlify Free | 300 credits a month; a production deploy costs 15 |
| Supabase Free | 500 MB database, 1 GB storage, 5 GB egress; paused after 1 week of inactivity |
| Open-Meteo free API | Non-commercial use only |
