# EPA Waste Reduction Model (WARM)

> Sources: https://www.epa.gov/waste-reduction-model · https://www.epa.gov/waste-reduction-model/versions-waste-reduction-model · spreadsheet https://www.epa.gov/system/files/documents/2023-12/warm_v16.xls · Retrieved 2026-12-14

- **Current version: Version 16, published December 2023.** It updated food waste, mixed electronics, the wood C&D materials and the economic factors.
- **Factors are in MTCO2E per short ton** for each pathway: source reduction, recycling, composting, combustion and landfilling.
- **Circlo's formula:** `CO2e avoided = (landfill factor − reuse or recycling factor) × short tons`.
  - Landfilling is the baseline, because surplus that is not sold is usually thrown away.
  - Use the *source reduction* factor when the material is reused as is, and the *recycling* factor when it is recycled.
- **Units:** 1 short ton = 2,000 lb = 0.907185 metric tons. Convert the listing quantity first.
- **Always label the result "estimate".** It is a model output, not a measurement.
- **Extraction:**
  - `examples/warm_extract.py` reads the Summary Data sheet into `examples/warm-v16.json` (25 materials, full precision).
  - Production copies it to `data/warm-v16.json`. That file is static and needs no API.
