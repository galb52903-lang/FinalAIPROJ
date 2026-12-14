# Environment variables, secrets, headers, access control

> Sources are given under each section below. All were retrieved 2026-12-14.

## Environment variables and Secrets Controller

> Sources: https://docs.netlify.com/build/environment-variables/overview/ · https://docs.netlify.com/build/environment-variables/secrets-controller/ · Retrieved 2026-12-14

- **Each variable has a scope and a value per deploy context.**
  - Scopes are Builds, Functions, Runtime and Post processing.
  - Contexts include production, Deploy Previews, branch deploys and dev.
- **Give Circlo's secrets Functions scope only:** `ANTHROPIC_API_KEY`, `GITHUB_TOKEN`, `BLS_API_KEY`.
- **Flag them "Contains secret values"** to get this policy:
  - Values become write-only and are masked in the UI, CLI and API, except in the `dev` context.
  - They must have explicit contexts and scopes.
  - They cannot use the Post processing scope.
  - The flag cannot be removed.
- **Secret scanning** checks repository code and build output for secret values and **fails the build** if one is found. This catches a key that leaks into `public/`.
- **Every change is recorded** in the team audit log.

## Custom headers

> Source: https://docs.netlify.com/manage/routing/headers/ · Retrieved 2026-12-14

- **Two ways to set them:** a `_headers` file in the publish directory (`public/_headers`), or `[[headers]]` tables in `netlify.toml`. **Circlo uses `public/_headers` only**, so there is one place to review.
- **Custom headers apply only to files Netlify serves itself.** They do **not** apply to function responses or proxied content. **Every Circlo function must set its own security headers** (`content-type`, `cache-control: no-store`, CSP where HTML is returned).
- **Headers are global for all deploy contexts.**

## Protecting deploys

> Sources: https://docs.netlify.com/manage/security/secure-access-to-sites/password-protection/ · …/protect-deploys/ · Retrieved 2026-12-14

- **Basic password protection for a whole site needs Pro.** Credit-based Free, Personal and Pro plans show **Project visibility** instead.
  - A private project requires a Netlify team login.
  - On Free and Personal, only the Team Owner can see a private project.
- **Rate limiting and firewall traffic rules** are also listed under Protect deploys. Check plan availability before relying on them.
- **Circlo does not rely on these.** The Agent Console is protected by the Supabase login and the `super_admin` role check in every agent function (decision 0008).
