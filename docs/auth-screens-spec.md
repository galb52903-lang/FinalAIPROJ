# Auth screens spec: sign up, log in, forgot password, Continue with Google

Step 11. This is a design spec only: no screens are built yet. Flow and copy are by **Wren** (`ux-designer-apple-hig`), visuals by **Sable** (`ui-designer-apple-liquid-glass`), and auth behaviour by **Kit** (`supabase-auth-engineer`). The code each screen calls is in `knowledge/supabase-auth-engineer/examples/auth-client.mjs`.

**Basis:**

- Apple HIG, from the designers' knowledge folders:
  - one primary action per screen,
  - 44 pt targets,
  - Liquid Glass only for navigation and controls.
- WCAG 2.2 AA:
  - **3.3.8 Accessible Authentication (Minimum):** no cognitive test. Paste and password managers must work.
  - 3.3.7 Redundant Entry.
  - 2.5.8 Target Size.
- Decision 0003: browsing needs no account. Sign-in is asked for only when the user acts.

## Where sign-in is asked for

| The user taps | Sheet title | After sign-in |
| --- | --- | --- |
| **Contact** or **Message** on a listing | "Sign in to contact this business" | Returns to the listing and opens the message |
| The **List** tab | "Sign in to list a material" | Opens Create listing; if there is no business yet, "Add your business" comes first |
| **Identify with AI** | "Sign in to use AI identification" | Returns to the photo step |
| The **Account** tab | "Sign in to Circlo" | Opens Account |

The sheet is a modal (HIG: a self-contained task), with **Cancel** at the top left. Cancel returns to exactly where the user was.

## Screens and copy (Wren)

| # | Screen (path) | Content, top to bottom | Primary action | Other actions |
| --- | --- | --- | --- | --- |
| 1 | Sign-in sheet | Title (from the table above) · **Continue with Google** button · divider "or" · Email · Password (with **Show** toggle) | **Log in** | "Forgot password?" link · "New to Circlo? **Create account**" |
| 2 | Create account | Title "Create your account" · **Continue with Google** · "or" · Your name · Work email · Password (hint below: "At least 10 characters. A passphrase works well.") | **Create account** | "Already have an account? **Log in**" · "By creating an account you agree to the Terms and Privacy Policy" (links) |
| 3 | Check your email | Icon · "Check your inbox" · "We sent a link to **ana@acme.test**. Open it on any device to confirm your email." | **Done** | "Didn't get it? **Send again**" (disabled for 60 s with a countdown, matching Supabase's 60 s limit) · "Wrong email? **Start again**" |
| 4 | Confirm email (`/auth/confirm?type=email`) | "Confirm your email" · "Tap Confirm to finish creating your Circlo account." | **Confirm** (calls `verifyOtp`; never on page load) | — |
| 5 | Forgot password | "Reset your password" · Email (prefilled from screen 1 if typed: 3.3.7) | **Send reset link** | "Back to log in" |
| 6 | Reset sent | "If an account uses that email, we've sent a link to reset your password." | **Done** | "Back to log in" |
| 7 | Set a new password (`/auth/confirm?type=recovery` → `/auth/update-password`) | "Choose a new password" · New password (with Show) | **Save password** | — |
| 8 | Google return (`/auth/callback`) | Spinner, "Signing you in…" (`role="status"`) | — | On error: the message + **Try again** + "Log in with email instead" |
| 9 | Add your business (first sign-in) | "Tell us about your business" · Business name · City · ZIP · Contact email (prefilled from the account) · Phone (optional) · "Buyers see your contact details only after they sign in." | **Save business** (calls `create_business`) | "Not now" (browse still works; List and Message ask again) |
| 10 | Account | Name · Email · Business · **Log out** (this device only) | — | — |

### Messages (exact copy, also in `auth-client.mjs`)

| Situation (Supabase code) | Message, shown under the field or in an inline banner |
| --- | --- |
| Wrong email or password (`invalid_credentials`) | "That email and password don't match. Try again, or reset your password." |
| Not confirmed yet (`email_not_confirmed`) | "Confirm your email first. Check your inbox for the link we sent." + **Send again** |
| Email already used (`user_already_exists`) | Same as success: screen 3. Never reveal that an account exists. |
| Weak password (`weak_password`) | "Choose a longer password: at least 10 characters, with a mix of letters, numbers and symbols." |
| Too many emails (`over_email_send_rate_limit`) | "We've sent too many emails just now. Wait a few minutes and try again." |
| Too many tries (`over_request_rate_limit`) | "Too many attempts. Wait a few minutes and try again." |
| Link expired or used (`otp_expired`) | "That link has expired or was already used. Request a new one." + **Send a new link** |
| Wrong device for Google (`bad_code_verifier`, `flow_state_not_found`) | "Finish signing in on the same browser where you started." + **Try again** |
| Email to non-team address before custom SMTP (`email_address_not_authorized`) | "We can't send email to that address yet. Contact Circlo support." |
| Google off (`provider_disabled`) | "Google sign-in isn't available right now. Use email and password." |
| Offline | "You're offline. Connect to sign in." (the buttons stay enabled; tapping shows this) |
| Agents page as a normal user | "This page is for Circlo admins." with a link Home. (The server also returns 403.) |
| Log out | Toast: "You're logged out on this device." |

## Accessibility (WCAG 2.2 AA)

- **3.3.8 Accessible Authentication:**
  - Fields use `autocomplete="email"`, `current-password` and `new-password` (`username` for the email on log in).
  - Paste is never blocked.
  - The **Show** toggle reveals the password.
  - No CAPTCHA in the MVP. If Supabase's CAPTCHA is turned on later, it needs an accessible alternative.
- **Labels are always visible,** not placeholders. Errors are tied to fields with `aria-describedby` and are announced once.
- **3.3.7 Redundant Entry:** the email typed on screen 1 carries over to screens 2 and 5. The contact email on screen 9 is prefilled.
- **Focus:** when a sheet opens, focus moves to its title. On an error, focus moves to the first invalid field.
- **Countdowns** ("Send again in 42 s") update the visible text, but only "You can send again now" is announced.

## Visual spec (Sable)

- **Layer:** the sheet and screens are **content**, on opaque `--color-surface` (#ffffff) over `--color-grouped-bg` (#f2f2f7). **No Liquid Glass** in auth screens. Glass stays on the tab bar, which the modal covers.
- **Primary button:** `--color-accent` #0f766e fill, white text, 5.47:1. Full width, 50 px high, radius 12 px.
- **Continue with Google:** white fill, 1 px #747775 border (4.53:1 against white), the multicolour Google "G" mark at 18 px, and the text "Continue with Google" in #111827.
  - Same height and width as the primary button, placed **above** the email form. It is a secondary style, so the screen keeps one filled primary action.
  - **Google's own branding guidelines could not be opened from this session (unverified).** Check the button against them before launch.
- **Fields:** 50 px high, 1 px #6b7280 border (4.83:1, which passes the 3:1 for UI parts), and a 2 px #0f766e focus ring with a 2 px offset.
  - Labels above the fields, 15 px, #374151 (9.24:1 on #f2f2f7).
- **Error text:** #b91c1c (6.47:1 on white, 5.80:1 on #f2f2f7), with an icon. Colour is never the only signal (1.4.1).
- **Success and confirmation text:** #166534 (7.13:1).
- **Type:** body 17 px, titles 28 px semibold, minimum 13 px for legal text.
- **Spacing:** 16 px side margins and 12 px between fields. The sheet respects `env(safe-area-inset-*)`.
- **Dark mode:** follows the existing tokens. New error and success tokens for dark mode wait for the token update (handoff below).

## Peer review (step 11)

| Reviewer | Finding | Fix (applied in this spec) |
| --- | --- | --- |
| Sable on Wren's flow | Two filled buttons on screen 1 (Google and Log in) broke "one primary action" | Google became the outlined secondary style |
| Sable on Wren's flow | The placeholder-only "Email" label in the first draft fails 3.3.2, and #9ca3af is only 2.54:1 (1.4.3) | Visible labels; no placeholders for required info |
| Wren on Sable's visuals | The error red #dc2626 in the first draft was 4.83:1 on white but 4.33:1 on #f2f2f7 | Changed to #b91c1c (5.80:1 on the grouped background) |
| Wren on Sable's visuals | The Google button had a 40 px height in the first draft | 50 px, the same as the primary button; 44 pt minimum |
| Kit on both | Confirm-on-load would let mail scanners use up the link | Screen 4 has a **Confirm** button; nothing happens on load |
| Kit on both | "Log out of all devices" was the default (supabase-js `global`) | Account → **Log out** is this device only (`scope: 'local'`) |
| Vera (security) | "This email is already registered" leaks accounts | The same screen 3 for new and existing emails |

## Handoffs from this spec

- **to ui-designer-apple-liquid-glass:**
  - add `--color-error` #b91c1c, `--color-success` #166534 and `--color-field-border` #6b7280 to `tokens.css` and `contrast-check.mjs`;
  - define the dark-mode values.
- **to qa-engineer:** Playwright flows for screens 1 to 10, with Supabase Auth mocked:
  - axe scans,
  - a check that no field blocks paste,
  - the 44 px targets.
- **to pwa-mobile-engineer:** test Continue with Google from an **installed iPhone Home Screen app**. The return may land in Safari (see `knowledge/supabase-auth-engineer/docs/sessions-redirects-and-client.md`).
