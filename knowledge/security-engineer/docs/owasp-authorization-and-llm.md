# OWASP: authorization, LLM prompt injection, secrets

> Sources are given under each section below. All were retrieved 2026-12-14.

## Authorization

> Source: https://cheatsheetseries.owasp.org/cheatsheets/Authorization_Cheat_Sheet.html · Retrieved 2026-12-14

- **Authorization is not authentication.** It verifies that *this* entity may do *this* action on *this* object.
- **Rules to apply:**
  - **Enforce least privilege,** horizontally (other businesses' rows) and vertically (user versus super_admin).
  - **Deny by default.** A function that does not recognise the role or action returns 403.
  - **Validate permissions on every request.** Do not trust a role that was cached in the browser or in a token claim. Circlo reads `profiles.role` from the database each time.
  - **Prevent IDOR.** An ID in the URL or body (`listing_id`, `conversation_id`) must be checked against the caller. RLS does this for Supabase queries. Functions must check it as well.
- **Broken Access Control is the top OWASP Top 10 category** (2021 #1; still in the current 2025 list, https://owasp.org/www-project-top-ten/).

## LLM prompt injection

> Source: https://cheatsheetseries.owasp.org/cheatsheets/LLM_Prompt_Injection_Prevention_Cheat_Sheet.html · Retrieved 2026-12-14

- **LLMs do not enforce a boundary between instructions and data.**
  - Text labels and delimiters are formatting, **not** an enforcement boundary.
  - Input screening (deny lists) can be used for logging, review or rate limiting, but **it is not a security boundary.**
- **Indirect injection** arrives through content the model reads. In Circlo that means:
  - listing text and photos (the identify flow);
  - repo files and chat history (the Agent Console).
- **Enforce permissions and validate parameters at the tool boundary, outside the model.** Apply least privilege. Treat model output as untrusted. For Circlo:
  - a hazard flag from the model can only tighten a listing's status;
  - `propose_changes` only stores a proposal;
  - Approve re-checks the role, the path allow-list and the size limits on the server;
  - the GitHub token is limited to one repo with Contents read and write.
- **Human-in-the-loop:** nothing reaches `main` without the super admin's click.
- **Invisible characters:** Unicode tag characters (U+E0000–U+E007F) can hide instructions. Strip or flag them in anything that is forwarded to the model or committed.
- **A refusal in the final response does not undo an action already taken.** Validate before you act, not after.

## Secrets management

> Source: https://cheatsheetseries.owasp.org/cheatsheets/Secrets_Management_Cheat_Sheet.html · Retrieved 2026-12-14

- **Never hardcode secrets in source code.** Centralize them; for Circlo that is Netlify environment variables marked secret.
- **Least privilege per secret:**
  - a GitHub token for one repo with Contents only;
  - an Anthropic key with a spend cap;
  - no Supabase secret key used for user requests.
- **Rotate them.** Rotation frequency follows privilege and exposure. Where a service allows two credentials at once, add the new one, switch, then revoke the old one.
- **Never log secrets,** including in error messages and in the Agent Console chat.
