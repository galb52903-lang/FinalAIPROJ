# EPA RCRA: what counts as hazardous waste

> Sources: https://www.epa.gov/hw/learn-basics-hazardous-waste · https://www.epa.gov/hw/defining-hazardous-waste-listed-characteristic-and-mixed-radiological-wastes · Retrieved 2026-12-14. Product research, not legal advice.

## The test EPA describes

1. **Is it a solid waste?**
2. **If so, is it a listed or a characteristic hazardous waste?**

**Generators must determine whether their own waste is hazardous** and oversee its fate. On Circlo, that responsibility stays with the supplier, which is why the declaration checkbox is required.

## Listed wastes (40 CFR part 261)

| List | What | Examples relevant to surplus |
| --- | --- | --- |
| **F** (261.31) | Non-specific-source wastes | Spent solvents F001–F005: acetone, xylene, toluene, methanol, MEK, trichloroethylene. Also electroplating sludges. |
| **K** (261.32) | Source-specific industry wastes | Coking residues, dye and pigment residues |
| **P** (261.33) | *Acutely* hazardous unused commercial chemical products | Pure or technical-grade unused chemicals being discarded |
| **U** (261.33) | Hazardous unused commercial chemical products | Same as P, without the acute toxicity |

**Note on P and U:** a "commercial chemical product" means 100% pure, technical grade, or the sole active ingredient. **Unused, leftover chemicals are exactly what a surplus marketplace might attract,** so Circlo prohibits chemicals outright.

## Characteristic wastes

| Characteristic | Code | Meaning |
| --- | --- | --- |
| Ignitability | D001 | Liquids with a flash point below 60 °C, ignitable compressed gases, oxidizers |
| Corrosivity | D002 | Strong acids and bases; corrode steel |
| Reactivity | D003 | Unstable, explosive, or reacts with water |
| Toxicity | D004–D043 | Leaches listed contaminants (TCLP) |

## What this means for Circlo's rules (decision 0004)

- **Circlo is not a hazardous-waste broker.** Anything listed or characteristic is **prohibited**.
- **Anything uncertain goes to `pending_review`,** never straight to published. That includes:
  - unknown liquids and drums;
  - batteries, mercury lamps and devices (universal waste);
  - aerosols, pesticides and used oil;
  - possible asbestos, lead paint and treated wood;
  - electronics.
- **Neither the AI nor the keyword pre-screen can *approve* anything.** Each can only send a listing to review. Only a super admin can publish a flagged listing, and that decision is logged.
