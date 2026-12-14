"""Worked example: sanity-check netlify.toml and the credit budget.

Run: python3 knowledge/netlify-engineer/examples/check-config.py
Free plan (netlify.com/pricing, 2026-12-14): 300 credits a month. Production deploy = 15 credits,
compute = 10 credits per GB-hour, bandwidth = 20 credits per GB, web requests = 2 credits per 10k.
"""
import pathlib
import tomllib

here = pathlib.Path(__file__).parent
cfg = tomllib.loads((here / "netlify.toml").read_text())
assert cfg["build"]["publish"] == "public"
assert cfg["functions"]["directory"] == "netlify/functions"
assert cfg["functions"]["agent-propose"]["background"] is True
assert cfg["functions"]["refresh-prices"]["schedule"] == "@daily"
assert cfg["dev"]["port"] == 8888
print("netlify.toml: parses; publish, functions, background, schedule and dev port are set")

# A month of demo use on the Free plan.
deploys, gb_hours, bandwidth_gb, requests = 12, 2.0, 3.0, 60_000
credits = deploys * 15 + gb_hours * 10 + bandwidth_gb * 20 + requests / 10_000 * 2
print(f"estimated credits: {credits:.0f} of 300 "
      f"(deploys {deploys * 15}, compute {gb_hours * 10:.0f}, bandwidth {bandwidth_gb * 20:.0f}, requests {requests / 10_000 * 2:.0f})")
print(f"most deploys this month with that other usage: {int((300 - (credits - deploys * 15)) // 15)}")
