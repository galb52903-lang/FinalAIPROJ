# Worked example: release gate for "Create listing"

Every box must be ticked, with evidence linked, before the orchestrator batches a production deploy (decision 0008: deploys cost credits).

## Automated (CI and local)

- [ ] Unit: `scoring`, `prescreen`, `identify` validator, `allowlist`, all green
- [ ] RLS: `supabase test db`, including "user cannot change own role" and "upload outside own folder fails"
- [ ] Function tests: `identify-material` returns
  - 401 with no token,
  - 403 for a suspended user,
  - 429 after 10 calls a day,
  - `pending_review` when the mocked Claude result has `hazard:true`
- [ ] Playwright `iphone`, `android` and `desktop`:
  - photo, then identify (mocked), then edit, then publish;
  - the offline draft is kept;
  - AI error leads to the "Fill in myself" path
- [ ] axe tags wcag2a, wcag2aa, wcag21aa and wcag22aa: 0 violations on each step
- [ ] Every tap target is at least 44 px (`examples/mobile-a11y-and-mock.mjs` check)

- [ ] DB: `bash tests/db/run-db-tests.sh` prints `ALL DB TESTS PASSED`, and `node --test tests/db/*.test.mjs` is green
- [ ] Auth: `node --test knowledge/supabase-auth-engineer/examples/*.test.mjs` is green (PKCE, safe redirects, no enumeration, local sign-out)
- [ ] Playwright, with Supabase Auth mocked: sign up, then the check-your-email screen; log in with a wrong password shows the friendly copy; forgot password shows the same message for known and unknown emails; Continue with Google calls `signInWithOAuth` with provider `google`; a normal user on `/agents` sees "This page is for Circlo admins." and the API returns 403

## Manual (results recorded in the PR or proposal)

- [ ] Real project: sign up, confirm on **another device**, log in, forgot password, set a new password, log out
- [ ] Real project: Continue with Google in desktop Chrome **and** from an installed iPhone Home Screen app

- [ ] Real iPhone (Safari): camera opens with `capture="environment"`; Share then Add to Home Screen installs; the app launches standalone
- [ ] Real Android (Chrome): the **Install app** button appears and works
- [ ] VoiceOver: the step titles, the "Identifying…" status and errors are announced once
- [ ] 200% text size: nothing is clipped; the tab bar labels are still readable
- [ ] Copy matches Wren's spec word for word

## Sign-off

| Reviewer | Area | Status |
| --- | --- | --- |
| security-engineer | function, policy, headers | ☐ |
| Sable | visuals | ☐ |
| Wren | flow and copy | ☐ |
| qa-engineer | everything above | ☐ |
