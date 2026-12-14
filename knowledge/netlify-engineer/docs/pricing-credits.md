# Credits and the Free plan

> Source: https://www.netlify.com/pricing/ · Retrieved 2026-12-14

- **One credit pool** covers deploys, compute, bandwidth and requests.
- **The Free plan includes 300 credits a month.** The pricing calculator shows how each meter turns into credits:

| Meter | Credits |
| --- | --- |
| Production deploy | 15 each |
| Functions compute | 10 per GB-hour |
| Bandwidth | 20 per GB |
| Web requests | 2 per 10k |

- **Deploy Previews are unlimited and do not cost deploy credits.** Only production deploys count.
- **Batch changes so that one deploy ships many commits.**
- **Rule of thumb for Circlo:**
  - 300 credits allow about **13 production deploys a month**, after an estimated 92 credits of other usage. `examples/check-config.py` prints this.
  - At that level the deploys use about 180 credits, for 272 in total.
