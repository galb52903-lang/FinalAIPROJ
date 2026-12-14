# Worked example: "Create listing" flow spec (Wren)

**Goal:** a supplier lists a material in under a minute.

**HIG basis:**

- The tab bar is for navigation, not actions. It stays visible, except under a modal.
- Labels are single words. Tabs are never disabled or hidden.
- The **List** tab opens this flow as a full-screen modal, because it is a self-contained task.

## Steps

| # | Screen | User does | System does | Copy |
| --- | --- | --- | --- | --- |
| 1 | Add photos | Takes or picks 1 to 3 photos | Resizes to 1568 px and uploads to Storage | Title "Add photos". Hint "Good light, whole pile in frame." |
| 2 | Identifying | Waits (about 5 to 15 s) | Calls `identify-material` | "Identifying your material…" with a progress indicator and a **Fill in myself** button |
| 3 | Check details | Reviews the prefilled fields and edits any | Highlights low-confidence fields | Banner if confidence < 0.6: "Please check these details." AI questions appear under the fields. |
| 4 | Price and pickup | Sets price (or Free), pickup window, city or ZIP | Shows the price insight and the CO2e estimate | "Typical for HDPE near you" · "≈ 2.4 t CO2e avoided (estimate)" |
| 5 | Declare and publish | Ticks the declaration and taps **Publish** | Runs the pre-screen and status rules | Checkbox: "This material is not hazardous waste, universal waste, or regulated chemical waste." |
| 6a | Published | — | Listing is live | "Your listing is live. We'll notify you when a buyer messages." |
| 6b | In review | — | Status `pending_review` | "This listing needs a quick safety review before it goes live. Most reviews take one business day." |

## States for every step

| State | What the user sees |
| --- | --- |
| Offline | "You need a connection to create a listing. Your draft is saved." (draft kept in IndexedDB) |
| AI limit reached (429) | "You've used today's 10 AI identifications. Fill in the details yourself, or try again tomorrow." |
| AI error | "AI is busy right now. Fill in the details yourself, or try again." |
| Upload failed | "Photo didn't upload. Try again." with a retry button |
| Validation | The error appears under its field, for example "Enter a quantity greater than 0." |

## Accessibility notes (WCAG 2.2)

- No step relies on drag (2.5.7). Photos are reordered with Move up and Move down buttons.
- Nothing already entered is asked for again (3.3.7). City and ZIP are prefilled from the business profile.
- The identifying status is announced once (`role="status"`), not repeatedly.
- Touch targets are at least 44 pt (HIG). The WCAG minimum is 24 × 24 CSS px.
