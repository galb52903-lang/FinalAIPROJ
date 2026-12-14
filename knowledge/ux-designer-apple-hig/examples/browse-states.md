# Worked example: every state of the Browse (search results) screen

| State | Title or area | Body copy | Action |
| --- | --- | --- | --- |
| First visit, no location | "Find materials near you" | "Enter a city or ZIP to see listings nearby." | City/ZIP field + **Search** |
| Loading | Skeleton cards (3) | `role="status"`: "Loading listings…" (announced once) | — |
| Results | "Listings near Miami Beach" | Card: title · "Match 94" · "4 miles away" · price · "≈ 0.9 t CO2e avoided (estimate)" | Tap a card to open the listing |
| No results | "No listings match yet" | "Try a larger distance or another material. We'll keep your search." | **Widen to 50 miles** · **Save this search** |
| Location not found | Under the field | "We couldn't find that city or ZIP." | Field keeps focus |
| Offline (cached) | Banner | "You're offline. Showing results from 10:42." | — |
| Offline (nothing cached) | `offline.html` | "You're offline. Browse needs a connection the first time." | **Try again** |
| Error | Banner | "Listings didn't load. Check your connection and try again." | **Try again** |

**Rules shown:**

- **The tab bar stays visible in every state.**
- **Nothing is disabled without an explanation.**
- **Distances are straight-line.**
- **The CO2e figure is always marked as an estimate.**
- **Match reasons come from `matchScore`,** for example "Same material (HDPE)".
