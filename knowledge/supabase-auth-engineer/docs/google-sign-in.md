# Continue with Google

> Sources, retrieved 2026-12-14:
> - https://supabase.com/docs/guides/auth/social-login/auth-google ("Updated Dec 10, 2026")
> - https://supabase.com/docs/reference/javascript/auth-signinwithoauth
> - https://supabase.com/docs/guides/auth/auth-identity-linking
> - https://supabase.com/docs/guides/auth/redirect-urls
>
> **Google's own pages were not reachable from this session** (developers.google.com and support.google.com were blocked by the network). The Google Cloud steps below come from Supabase's guide. Google's exact menu names are **unverified**: check them in the console.

## Google Cloud side (done by the user, once)

1. **Create or choose a project** in Google Cloud.
2. **Google Auth Platform console:**
   - **Audience:** set which Google users may sign in. An app in "Testing" allows only listed test users (unverified detail, so check the console).
   - **Data Access (Scopes):** add `openid` by hand. `.../auth/userinfo.email` and `.../auth/userinfo.profile` are added by default. "If you add more scopes, especially those on the sensitive or restricted list your application might be subject to verification which may take a long time." Circlo adds **no** other scopes.
   - **Branding:** app name, logo, and links to the privacy policy and terms. Brand verification can take a few business days. It is optional for the MVP.
3. **Clients:** create an OAuth client ID with application type **Web application**.
   - **Authorized JavaScript origins:** the app's URL, for example `https://<site>.netlify.app`, plus `http://localhost:8888` while developing. "Remember to remove this when your application goes into production."
   - **Authorized redirect URIs:** the Supabase callback, `https://<project-ref>.supabase.co/auth/v1/callback`. The dashboard's Google provider page shows the exact value.
   - Save the **Client ID** and the **Client Secret**.

## Supabase side

- **Authentication > Sign In / Providers > Google:**
  - Enable the provider.
  - Paste the Client ID and the **Client Secret**. The secret lives **only here**, never in code, prompts, docs, Netlify or GitHub.
- **Authentication > URL Configuration:**
  - **Site URL** is the production Netlify URL. It is the fallback, and it is "critical for email confirmations and password resets".
  - **Redirect URLs** must hold every `redirectTo` that Circlo uses. See `sessions-redirects-and-client.md`.

## Browser code

```js
await supabase.auth.signInWithOAuth({
  provider: 'google',
  options: { redirectTo: `${location.origin}/auth/callback?next=%2F` },
});
```

- The browser leaves for Google's consent screen, then comes back through Supabase to `redirectTo`.
  - With the implicit flow, the tokens are in the URL fragment.
  - With PKCE (Circlo), a `?code=` comes back, and `detectSessionInUrl: true` exchanges it.
- If `redirectTo` is not on the allow-list, "Supabase Auth ignores it and redirects elsewhere, usually to your Site URL".
- On failure, the redirect carries `error_code` and `error_description` in the URL. Read them and show friendly copy.
- **Do not request `access_type: 'offline'` or extra scopes.** Circlo needs no Google API access, only sign-in.

## One person, two sign-in methods

- "Supabase Auth automatically links identities with the same email address to a single user."
- So a user who signed up with email and password and later uses Continue with Google with the same address lands on the **same** `auth.users` row, the same `profiles` row and the same business.
- Manual linking (`linkIdentity`) is beta and off by default. Circlo does not use it.

## Phishing and trust

- Without a custom domain, Google's consent screen shows `<project-ref>.supabase.co`. Supabase recommends a custom domain and verified branding, because this "makes phishing attempts easier to spot by your users".
- A custom domain is a paid Supabase add-on (**unverified for the current price**). It is a decision for later, not the MVP.

## What Google sign-in means for Circlo's rules

- **A Google sign-in counts as a confirmed email** (docs/06: "Supabase email confirmation, or Google sign-in").
- **The profile trigger reads `full_name` or `name` from Google's metadata, for `display_name` only.**
- **`user_metadata` "is editable by the user without any checks".** It is never used for roles or authorization.
