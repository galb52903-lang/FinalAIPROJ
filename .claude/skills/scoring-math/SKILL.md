---
name: scoring-math
description: "Implement and test Circlo's match score, haversine distance, BLS price trend and EPA WARM CO2e math. Use for matching, price insight or CO2e code and tests."
---

# Scoring math

## Match score

The full spec is in docs/01-use-case-and-scoring.md.

- **Hard filters:** same category; not hazard-flagged; status `published`; distance ≤ max; not expired.
- **Weights.** These live in `data/match-weights.json` (source and version inside; they add up to 100). Read them from the file, never hard-code them. The table below must match it.

  | Factor | Weight |
  | --- | --- |
  | Material fit | 30 |
  | Distance | 20 |
  | Quantity | 15 |
  | Price vs budget | 15 |
  | Condition | 10 |
  | Supplier trust | 5 |
  | Timing | 5 |
- **Result.** `score = round(Σ weight × factor)`. Return the top 3 factors as plain-language reasons.

## Haversine (miles)

```
a = sin²(Δlat/2) + cos(lat1)·cos(lat2)·sin²(Δlon/2);  d = 2·3958.8·asin(√a)
```

Test: Miami (25.77427, −80.19366) to Miami Beach (25.79065, −80.13005) should be about 4 miles.

## Price insight

- The BLS PPI is an **index**, not dollars. Show the 12-month % change from `price_index`.
- Compare the listing price per unit with the median of ≥ 5 similar listings within 100 miles:
  - more than 15% below the median is "Below typical",
  - more than 15% above is "Above typical",
  - otherwise "Typical".

## CO2e avoided (EPA WARM v16, MTCO2E per short ton)

`avoided = (landfill − pathway) × short_tons`. The pathway is source reduction for reuse, or recycling for recyclers.

Example: 2 short tons of Dimensional Lumber reused = (−0.92 − (−2.11)) × 2 = 2.38.

## Rules

- Pure functions, no I/O, 100% unit-test coverage.
- Round only for display.
- Label CO2e as an estimate and link to EPA WARM.
