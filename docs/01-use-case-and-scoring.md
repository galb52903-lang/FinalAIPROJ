# 1. Use case, market and scoring

Circlo connects businesses with surplus industrial materials (suppliers) to businesses that can reuse, recycle or repurpose them (buyers). The MVP needs three numbers, all explainable to the user: a **match score** (0 to 100), a **price insight** and a **CO2e avoided** estimate.

Retrieved 2026-12-14. Sources are listed at the end.

## The problem in numbers

| Fact | Value | Source |
| --- | --- | --- |
| US construction and demolition (C&D) debris generated, 2018 | 600 million tons, more than twice municipal solid waste | EPA C&D |
| C&D debris sent to landfills, 2018 | just under 145 million tons (just over 455 million tons went to next use) | EPA C&D |
| US municipal solid waste generated, 2018 | 292.4 million tons; 32.1% recycled and composted | EPA Facts and Figures |
| Plastics share of MSW, 2018 | 35.7 million tons (12.2%) | EPA Facts and Figures |
| Wood packaging recycled, 2018 | 3.1 million tons | EPA Facts and Figures |

These are the latest EPA national figures (2018 data). They show the size of the waste stream, not Circlo's addressable market. Sizing the market for B2B surplus trading is an open question.

## Who uses Circlo

| Side | Examples | What they want |
| --- | --- | --- |
| Suppliers | Manufacturers with offcuts and overstock, contractors and demolition firms, warehouses with pallets and cardboard, distributors with discontinued stock | Avoid disposal fees, recover some value, report waste diverted |
| Buyers | Small manufacturers, makers and fabricators, builders using reclaimed materials, recyclers and processors, schools and nonprofits | Lower material cost, local pickup, known quantity and condition |

Competitors exist in this space, for example surplus-asset reuse platforms, materials exchanges and scrap trading sites. This session could not open competitor sites, so no claims are made about them here. **Open question:** research 3 to 5 competitors and their fees before the business plan is finalized.

## Revenue streams (later phases)

| Stream | How it works | Phase |
| --- | --- | --- |
| Transaction commission | Platform fee on each paid order, using Stripe Connect `application_fee_amount` (see [04-architecture](04-architecture.md)) | After MVP |
| Premium subscription | Featured listings, more AI identifications, analytics for suppliers | After MVP |
| Logistics services | Booked pickup and delivery with partner haulers | Later |
| Market analytics | Aggregated, anonymized price and volume trends by material and region | Later |

## Material taxonomy

The taxonomy is aligned with EPA WARM material names, so every listing can get a CO2e factor.

| Circlo category | Subtypes (examples) | WARM material used for CO2e |
| --- | --- | --- |
| Wood | Dimensional lumber, plywood/MDF, pallets, flooring | Dimensional Lumber, Medium-density Fiberboard, Wood Flooring |
| Metal | Structural steel, steel sheet, aluminum, copper wire, mixed metal | Structural Steel, Steel Cans, Aluminum Ingot, Copper Wire, Mixed Metals |
| Plastic | HDPE, PET, PP, PVC, LDPE, mixed plastics | Same names in WARM |
| Paper and cardboard | Corrugated boxes, mixed paper | Corrugated Containers, Mixed Paper (general) |
| Construction materials | Concrete, bricks, drywall, shingles, insulation, vinyl flooring, carpet, glass | Concrete, Clay Bricks, Drywall, Asphalt Shingles, Fiberglass Insulation, Vinyl Flooring, Carpet, Glass |
| Other | Tires, textiles, mixed | Tires, or no factor (CO2e shown as "not estimated") |

## Match score (0 to 100)

A buyer posts a **need**: category and subtype, minimum and maximum quantity, unit, location, maximum distance, budget, wanted-by date and acceptable conditions. Each active listing is scored against it.

**Hard filters run first.** These remove a listing outright, with no score:

- the category is different,
- the listing has a hazard flag or is not `published`,
- the distance is more than the buyer's maximum,
- the listing has expired.

**Then the weighted score:**

| Factor | Weight | How it is computed |
| --- | --- | --- |
| Material and grade fit | 30 | Same subtype = 1.0; same category but different subtype = 0.5; grade or condition text matched by the AI tags adds up to 0.2 (capped at 1.0) |
| Distance | 20 | `1 - distance / max_distance`, where distance is the haversine distance between the two geocoded points |
| Quantity fit | 15 | 1.0 if the listing quantity is within the buyer's range; otherwise `available / wanted`, capped at 1.0 |
| Price against budget | 15 | 1.0 if free or at or under budget; falls linearly to 0 at 2x budget |
| Condition | 10 | new = 1.0, like new = 0.85, used good = 0.7, used fair = 0.5, scrap = 0.3 (only if the buyer accepts it) |
| Supplier trust | 5 | verified business = 1.0, email-verified only = 0.5 |
| Timing | 5 | 1.0 if pickup is available before the wanted-by date, else 0.3 |

`score = round(sum(weight × factor))`. The match card shows the top three factors as plain reasons, for example "Same material (HDPE)", "12 miles away" and "Within your budget". The weights live in one config file, [`data/match-weights.json`](../data/match-weights.json) (with its source and version), so the matching engineer can tune them without changing code. The `scoring-math` skill points to the same file. The table above and the file must agree: the weights add up to 100.

**Haversine distance** (Earth radius 3,958.8 miles):

```
a = sin²(Δlat/2) + cos(lat1)·cos(lat2)·sin²(Δlon/2)
d = 2 · 3958.8 · asin(√a)
```

Coordinates come from the Open-Meteo Geocoding API, which accepts a city name or a postal code. Circlo stores city or ZIP-level coordinates, never a street address, so a listing does not reveal a business's exact location (see [04-architecture](04-architecture.md)).

## Price insight

The BLS Producer Price Index (PPI) is an **index**, not a price in dollars. It tells you whether a material's market is rising or falling, not what a ton is worth. The price insight therefore combines two signals:

1. **Market trend (BLS PPI).** The percent change of the material's PPI over 12 months, for example "Iron and steel scrap prices +14.8% over 12 months (preliminary, Oct 2026)" (the real WPU1012 figure from the 2026-12-14 run; the title is still to be confirmed). This is refreshed once a day by a scheduled function and cached.
2. **Circlo comparables.** The median price per unit of similar published listings within 100 miles, once there are at least 5 of them. Below 5 the insight says "Not enough listings yet to compare".

The listing then shows one of: "Below typical", "Typical" or "Above typical" (more than 15% from the median), plus the trend line.

PPI series that returned data from the BLS API v1 on 2026-12-14 (latest value October 2026, preliminary):

| Series ID | Latest index | Intended Circlo category |
| --- | --- | --- |
| WPU1012 | 593.620 | Metal: iron and steel scrap (title to confirm) |
| WPU101211 | 547.396 | Returned data; title and fit unverified |
| WPU1023 | 723.393 | Returned data; title and fit unverified |
| WPU081 | 275.584 | Wood: lumber (title to confirm) |
| WPU0912 | 263.456 | Paper and paperboard (title to confirm) |

**Open question:** the series titles could not be confirmed in this session (data.bls.gov was not reachable). The 12-month changes for the three series with an intended category are in `knowledge/api-integration-expert/docs/bls-ppi.md`. The API expert must confirm each series' title, using the BLS Data Finder or the v2 catalog option (which needs a BLS key, decision 0013), and find plastic-resin and construction-material series, before the mapping is used. The series ID `WPU0661` does not exist.

## CO2e avoided (EPA WARM v16)

EPA's Waste Reduction Model (WARM) gives emission factors in **metric tons CO2e per short ton** of material, for each management path. Circlo assumes the material would otherwise have been landfilled:

```
CO2e avoided (MTCO2E) = (landfill factor − pathway factor) × short tons
```

where the pathway is **source reduction** for direct reuse, or **recycling** when the buyer is a recycler. Using source reduction for reuse is an approximation: reusing a material avoids producing new material. The UI must call the result an estimate and link to WARM.

Factors from WARM version 16 (published December 2023), Summary Data sheet, rounded to 2 decimals:

| WARM material | Source reduction | Recycling | Landfilling |
| --- | --- | --- | --- |
| Aluminum Ingot | -7.48 | -7.20 | 0.02 |
| Copper Wire | -6.72 | -4.49 | 0.02 |
| Mixed Paper (general) | -6.07 | -3.55 | 0.07 |
| Corrugated Containers | -5.58 | -3.14 | 0.18 |
| Tires | -4.30 | -0.38 | 0.02 |
| Wood Flooring | -4.11 | -3.68 | -0.86 |
| Carpet | -3.68 | -2.38 | 0.02 |
| Mixed Metals | -3.65 | -4.39 | 0.02 |
| Medium-density Fiberboard | -3.05 | NA | -0.85 |
| Steel Cans | -3.03 | -1.83 | 0.02 |
| PET | -2.17 | -1.04 | 0.02 |
| Dimensional Lumber | -2.11 | -1.66 | -0.92 |
| PVC | -1.93 | NA | 0.02 |
| Mixed Plastics | -1.87 | -0.93 | 0.02 |
| LDPE | -1.80 | NA | 0.02 |
| Structural Steel | -1.67 | -1.93 | 0.02 |
| PP | -1.52 | -0.79 | 0.02 |
| HDPE | -1.42 | -0.76 | 0.02 |
| Vinyl Flooring | -0.58 | NA | 0.02 |
| Glass | -0.53 | -0.28 | 0.02 |
| Fiberglass Insulation | -0.38 | NA | 0.02 |
| Clay Bricks | -0.27 | NA | 0.02 |
| Drywall | -0.22 | 0.03 | -0.06 |
| Asphalt Shingles | -0.19 | -0.09 | 0.02 |
| Concrete | NA | -0.01 | 0.02 |

**Worked example.** 2 short tons of dimensional lumber, reused instead of landfilled: (−0.92 − (−2.11)) × 2 = **2.38 MTCO2E avoided**. Store the full-precision factors in a JSON file in the repo, with the WARM version, so the math can be tested and updated.

**Landfill waste avoided** is the listing weight itself, shown in short tons and pounds. The AI estimates weight from the photo and the supplier confirms it (see [02-ai-material-identification](02-ai-material-identification.md)).

## Sources

- EPA, Sustainable Management of Construction and Demolition Materials: https://www.epa.gov/smm/sustainable-management-construction-and-demolition-materials
- EPA, National Overview: Facts and Figures on Materials, Wastes and Recycling: https://www.epa.gov/facts-and-figures-about-materials-waste-and-recycling/national-overview-facts-and-figures-materials
- EPA, Waste Reduction Model: https://www.epa.gov/waste-reduction-model
- EPA, Versions of WARM (v16, December 2023, spreadsheet): https://www.epa.gov/waste-reduction-model/versions-waste-reduction-model
- BLS Public Data API FAQs: https://www.bls.gov/developers/api_faqs.htm
- Open-Meteo Geocoding API: https://open-meteo.com/en/docs/geocoding-api
- Stripe Connect destination charges: https://docs.stripe.com/connect/destination-charges
