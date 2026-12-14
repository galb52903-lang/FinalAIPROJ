# Circlo scoring spec: match score, distance, price, CO2e

> Sources: docs/01-use-case-and-scoring.md (Circlo research, 2026-12-14) · EPA WARM v16 https://www.epa.gov/waste-reduction-model · BLS PPI https://www.bls.gov/ppi/ · see also `knowledge/api-integration-expert/docs/` · Retrieved 2026-12-14

## Hard filters (any one removes the listing)

A listing is removed if any of these is true:

- the category differs;
- `hazard_flag` is set, or the status is not `published`;
- it has expired;
- its condition is not one the buyer accepts;
- it is farther than the buyer's `max_distance_mi`.

## Weighted score (0–100)

| Factor | Weight | Value (0–1) |
| --- | --- | --- |
| Material | 30 | Same subtype 1, same category 0.5 |
| Distance | 20 | `1 − miles / max_distance` |
| Quantity | 15 | 1 inside [min, max], else `min(1, qty/min)` |
| Price | 15 | 1 within budget, then falls linearly to 0 at 2× budget |
| Condition | 10 | new 1, like_new 0.85, used_good 0.7, used_fair 0.5, scrap 0.3 |
| Trust | 5 | Verified 1, email 0.5, none 0 |
| Timing | 5 | 1 if pickup is on or before the wanted-by date, else 0.3 |

- **Round to an integer.**
- **Ties go to the nearer listing.** This was found while building `examples/rank-demo.mjs`.
- **Show the top 3 reasons,** ordered by weighted points.

## Distance

- **Haversine** with an Earth radius of 3958.8 mi on geocoded coordinates (Open-Meteo).
- **This is straight-line distance, not driving distance.** Say "miles away", never "miles drive".
- **Under 1 mile, show "Less than 1 mile away".**

## Price insight (two signals; never a dollar value invented from an index)

1. **Market trend:** the BLS PPI 12-month percent change, `(latest − same month last year) / same month last year × 100`, labelled "(preliminary)" when the footnote is P.
2. **Listing comparison:** the unit price against the median of comparable listings (same subtype, same unit, within 100 mi, last 90 days).
   - Below 0.85× median is "Below typical"; above 1.15× is "Above typical"; otherwise "Typical".
   - **Fewer than 5 comparables gives "Not enough listings yet to compare".** At launch this is the common case.

## CO2e avoided

- **Formula:** `(WARM landfilling − WARM source_reduction) × short tons`, using the **listing's own material**, not the buyer's.
- **If WARM has no factor for that pathway,** show "CO2e not estimated". For example, WARM v16 has no LDPE *recycling* factor.
- **Always label it "estimate".**
