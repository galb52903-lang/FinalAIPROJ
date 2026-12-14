# OWASP: file upload and Content Security Policy

> Sources are given under each section below. All were retrieved 2026-12-14.

## File upload (listing photos)

> Source: https://cheatsheetseries.owasp.org/cheatsheets/File_Upload_Cheat_Sheet.html · Retrieved 2026-12-14

- **Content-Type comes from the user and is trivially spoofed.** Use it only as a quick check, alongside the **file signature** (magic bytes: JPEG `FF D8 FF`, PNG `89 50 4E 47`, WebP `RIFF....WEBP`).
- **List allowed extensions:** jpg, jpeg, png, webp. Block everything else, including SVG, which can carry script.
- **Rename files to a random name (UUID).** Circlo uses `<business_id>/<listing_id>/<uuid>.jpg`. The user's filename is never used in the path.
- **Re-encode images** to an allowed format and strip metadata. The browser re-encodes to JPEG when it resizes to 1568 px, which also removes EXIF GPS. This does not guarantee safety, so keep the bucket private.
- **Set size limits.** Use a Supabase bucket `file_size_limit` (for example 5 MB) and `allowed_mime_types`.
- **Only authorized users upload,** and only into their own folder (storage RLS).

## Content Security Policy

> Source: https://cheatsheetseries.owasp.org/cheatsheets/Content_Security_Policy_Cheat_Sheet.html · Retrieved 2026-12-14

- **Prefer a strict CSP:** `script-src` with nonces or hashes and `'strict-dynamic'`. Circlo is a static PWA with no inline scripts, so `script-src 'self'` works.
- **`frame-ancestors 'none'`** gives clickjacking protection. It replaces the older `X-Frame-Options` header. **It does not work in a `<meta>` CSP,** so it must be sent as a header.
- **Use `object-src 'none'`** when embeds are not needed. `plugin-types` was removed from the spec.
- **`connect-src` must list the Supabase project URL** (https). No `wss:` is needed, because messaging polls (decision 0005). The browser never talks to Claude, GitHub or BLS directly.
- **Netlify applies `_headers` only to static files,** not to function responses (see the netlify-engineer docs). Functions set `content-type`, `cache-control: no-store` and `x-content-type-options: nosniff` themselves.
