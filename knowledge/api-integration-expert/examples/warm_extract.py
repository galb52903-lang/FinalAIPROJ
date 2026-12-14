"""Worked example: turn EPA WARM v16 into Circlo's data/warm-v16.json.

Download (once): https://www.epa.gov/system/files/documents/2023-12/warm_v16.xls
Run:  pip install xlrd && python3 warm_extract.py warm_v16.xls > warm-v16.json

Reads the 'Summary Data' sheet. Units: MTCO2E per short ton (cell A63 says
"All Units in MTCO2E/ton"). Keeps full precision; "NA" becomes null.
"""
import json
import sys

import xlrd

MATERIALS = [
    "Aluminum Ingot", "Steel Cans", "Structural Steel", "Copper Wire", "Mixed Metals",
    "Dimensional Lumber", "Medium-density Fiberboard", "Wood Flooring",
    "Corrugated Containers", "Mixed Paper (general)",
    "HDPE", "LDPE", "PET", "PP", "PVC", "Mixed Plastics",
    "Glass", "Concrete", "Clay Bricks", "Drywall", "Asphalt Shingles",
    "Fiberglass Insulation", "Vinyl Flooring", "Carpet", "Tires",
]


def num(v):
    return v if isinstance(v, float) else None


def main(path):
    sheet = xlrd.open_workbook(path).sheet_by_name("Summary Data")
    assert sheet.cell_value(0, 1).startswith("Source Reduction")
    assert sheet.cell_value(0, 2).startswith("Recycling")
    assert sheet.cell_value(0, 3).startswith("Landfilling")
    factors = {}
    for r in range(1, sheet.nrows):
        name = sheet.cell_value(r, 0)
        if name in MATERIALS:
            factors[name] = {
                "source_reduction": num(sheet.cell_value(r, 1)),
                "recycling": num(sheet.cell_value(r, 2)),
                "landfilling": num(sheet.cell_value(r, 3)),
            }
    missing = sorted(set(MATERIALS) - set(factors))
    assert not missing, f"not found in WARM: {missing}"
    json.dump({
        "source": "https://www.epa.gov/system/files/documents/2023-12/warm_v16.xls",
        "version": "WARM v16 (December 2023)",
        "units": "MTCO2E per short ton",
        "factors": factors,
    }, sys.stdout, indent=2)


if __name__ == "__main__":
    main(sys.argv[1])
