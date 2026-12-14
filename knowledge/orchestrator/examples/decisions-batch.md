# Worked example: asking the user for decisions, all together

After a wave, the orchestrator collects every "Decision for the user" from the experts' reports. It removes duplicates and asks them **in one message**, each with a recommendation. Here is an illustrative wave-2 batch; the options are real open questions from docs/README.

> **3 decisions before wave 3** (my recommendation first):
>
> 1. **Geocoding for a commercial launch.** The free Open-Meteo API is non-commercial only (api-integration-expert).
>    - **(a, recommended)** Keep the free API for the demo and buy the paid plan before launch.
>    - (b) Switch to a different geocoder now.
> 2. **Photo detail versus cost.** Claude accepts up to 2576 px on the 5.5 models; we resize to 1568 px (ai-material-identification-engineer).
>    - **(a, recommended)** Keep 1568 px, about 2.4K tokens a photo.
>    - (b) Use 2048 px for better identification, about 1.7× the image tokens.
> 3. **Supabase Free pauses after 1 week idle** (supabase-data-engineer).
>    - **(a, recommended)** Accept it for the demo and open the app weekly.
>    - (b) Move to Pro before the class demo.

**Rules shown:**

- **Every question names the expert it came from.**
- **Each option is one line.**
- **The recommendation comes first.**
- **Nothing is changed until the user answers.** Accepted answers become ADRs (`docs/decisions/0010+`).
- **Questions that the docs or decisions already answer are not asked again.**
