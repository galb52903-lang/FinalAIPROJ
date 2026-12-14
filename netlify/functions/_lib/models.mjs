// The ONE place that maps agent `model:` aliases to Claude API model IDs (docs/05, "Alias to model ID mapping").
// Kept in function code, not data/*.json, because agents may edit data/ (decision 0007) and a bad ID would
// break every agent call. Model IDs from the Claude API reference bundled with Claude Code (cached 2026-11-03).
export const MODEL_IDS = Object.freeze({
  opus: 'claude-opus-5-5',
  sonnet: 'claude-sonnet-5-5',
  haiku: 'claude-haiku-5-5',
  fable: 'claude-fable-5-2',
});
export const DEFAULT_ALIAS = 'sonnet'; // `inherit` or missing (docs/05)
const KNOWN_IDS = new Set(Object.values(MODEL_IDS));

// Server-side refusal fallbacks (beta). "default" routes by refusal category, so no model list to maintain.
// Not offered for Haiku 5.5 (no server-side fallback for it).
// Beta name from the bundled claude-api skill; confirmed in the installed SDK's types
// (node_modules/@anthropic-ai/sdk/resources/beta/messages/messages.d.mts, @anthropic-ai/sdk 1.20.0).
const FALLBACK_BETA = 'server-side-fallback-2026-07-01';
const FALLBACK_MODELS = new Set(['claude-opus-5-5', 'claude-sonnet-5-5', 'claude-fable-5-2']);

/** resolveModel('opus') -> { alias: 'opus', id: 'claude-opus-5-5' }. Unknown values fall back to the default. */
export function resolveModel(alias) {
  if (typeof alias === 'string' && MODEL_IDS[alias]) return { alias, id: MODEL_IDS[alias] };
  if (typeof alias === 'string' && KNOWN_IDS.has(alias)) return { alias, id: alias };
  return { alias: alias === 'inherit' ? 'inherit' : DEFAULT_ALIAS, id: MODEL_IDS[DEFAULT_ALIAS] };
}

// Per-job request settings. Thinking is left at each model's default (adaptive on every model above;
// Opus 5.5 rejects disabling it), so depth is set with effort. Effort is explicit because Opus 5.5 and
// Haiku 5.5 default to medium while the others default to high.
//   chat:    a streaming function has 60 s, so low effort and a cap that ends well inside it (docs/05).
//   propose: a background function has 15 min, so high effort and room for whole files in the tool input.
const JOBS = {
  chat: { max_tokens: 4000, effort: 'low' },
  propose: { max_tokens: 32000, effort: 'high' },
};

/** Request fields for a job: { model, max_tokens, output_config, betas?, fallbacks? }. */
export function requestSettings(modelId, job) {
  const j = JOBS[job];
  if (!j) throw new Error(`unknown job ${job}`);
  const out = { model: modelId, max_tokens: j.max_tokens, output_config: { effort: j.effort } };
  if (FALLBACK_MODELS.has(modelId)) {
    out.betas = [FALLBACK_BETA];
    out.fallbacks = 'default';
  }
  return out;
}
