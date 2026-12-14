# Worked example: review queue decisions

The super admin sees flagged listings oldest first. Each decision needs a reason, which is stored in `moderation_log`.

| Listing (photo plus text) | Pre-screen | AI hazard | Admin decision | Why |
| --- | --- | --- | --- | --- |
| "40 pallets of HDPE offcuts, clean" | — | no | *(never queued; published)* | No flags |
| "6 drums, unknown liquid, from plant closure" | Unknown container contents | yes | **Reject** | Unknown contents may be F/P/U-listed or D001. Ask the supplier to use a licensed hazardous-waste hauler. |
| "Box of 200 T8 fluorescent tubes, new in box" | Mercury lamps (universal waste) | yes | **Reject** | Lamps contain mercury. Point to universal-waste recycling. |
| "Acrylic sheets, protective film still on" | "acid" matched inside "acrylic"? **No:** the word-boundary match prevents it | no | *(published)* | Shows why the pre-screen matches whole words (see `prescreen.test.mjs`) |
| "Used pallets, a few oily stains" | Oily or contaminated | no | **Approve with edit** | Wood pallets with minor staining are not used oil. Admin adds "minor staining" to the description. Logged. |
| "Vintage 9x9 floor tiles, 300 sq ft" | Possible asbestos | yes | **Reject** | 9x9 tiles may contain asbestos. Cannot be verified from a photo. |
| "Railroad ties, 50" | Lead paint or treated wood | yes | **Reject** | Creosote-treated. Many states restrict resale. |

## Rules shown

- **The supplier is notified with the reason and a link to the policy.** They are never told how to rephrase to get past the filter.
- **Two rejected listings in 30 days** lead to an account review (the business is set to `verification_pending`).
- **The queue target is 1 business day,** which matches the copy shown to suppliers.
