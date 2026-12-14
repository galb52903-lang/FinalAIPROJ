// Worked example: build the Claude request for photo-to-listing, and validate the answer.
// Run the tests: node --test knowledge/ai-material-identification-engineer/examples/identify.test.mjs
// Facts used (platform.claude.com docs, 2026-12-14):
// - structured output: output_config.format = { type: "json_schema", schema }
// - schemas need additionalProperties:false; numeric/length constraints are NOT supported -> check in code
// - prompt caching: cache_control {type:"ephemeral"}; min 512 tokens on the 5.5 models;
//   cache write = 1.25x input price, cache read = 0.05x on Sonnet 5.5
// - Sonnet 5.5 runs adaptive thinking by default (effort defaults to high). Thinking tokens count
//   against max_tokens and are billed as output tokens -> max_tokens 4000, effort set explicitly
// - stop_reason "refusal" and "max_tokens" must be checked BEFORE parsing the text
// - image sources: base64 | url | file; recommended ~1568 px long edge

export const MODEL = process.env.CIRCLO_VISION_MODEL ?? 'claude-sonnet-5-5';
export const MAX_TOKENS = 4000;
export const EFFORT = 'medium';

// The 25 WARM v16 material names (keys of knowledge/api-integration-expert/examples/warm-v16.json).
// A test compares this list with that file; regenerate it when the file changes (decision 0012).
export const WARM_MATERIALS = [
  'Steel Cans',
  'Copper Wire',
  'Glass',
  'HDPE',
  'LDPE',
  'PET',
  'Corrugated Containers',
  'Dimensional Lumber',
  'Medium-density Fiberboard',
  'Structural Steel',
  'Mixed Paper (general)',
  'Mixed Metals',
  'Mixed Plastics',
  'Carpet',
  'Clay Bricks',
  'Concrete',
  'Tires',
  'Asphalt Shingles',
  'Drywall',
  'Fiberglass Insulation',
  'Vinyl Flooring',
  'Wood Flooring',
  'Aluminum Ingot',
  'PP',
  'PVC',
];
export const WARM_ENUM = [...WARM_MATERIALS, 'none'];

// Fields the supplier may be asked to double-check. Hazard fields are handled by hazard_flag.
export const UNCERTAIN_FIELD_NAMES = ['category', 'subtype', 'title', 'description', 'condition',
  'estimated_quantity', 'quantity_unit', 'estimated_weight_lbs', 'warm_material'];

export const LISTING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['category', 'subtype', 'title', 'description', 'condition', 'estimated_quantity',
    'quantity_unit', 'estimated_weight_lbs', 'hazard_flag', 'hazard_reason', 'warm_material',
    'confidence', 'questions', 'uncertain_fields'],
  properties: {
    category: { type: 'string', enum: ['wood', 'metal', 'plastic', 'paper_cardboard', 'construction', 'other'] },
    subtype: { type: 'string' },
    title: { type: 'string' },
    description: { type: 'string' },
    condition: { type: 'string', enum: ['new', 'like_new', 'used_good', 'used_fair', 'scrap'] },
    estimated_quantity: { type: 'number' },
    quantity_unit: { type: 'string', enum: ['pieces', 'pallets', 'lbs', 'short_tons', 'cubic_yards', 'linear_ft', 'sq_ft'] },
    estimated_weight_lbs: { type: 'number' },
    hazard_flag: { type: 'boolean' },
    hazard_reason: { type: 'string' },
    warm_material: { type: 'string', enum: WARM_ENUM },
    confidence: { type: 'number' },
    questions: { type: 'array', items: { type: 'string' } },
    uncertain_fields: { type: 'array', items: { type: 'string', enum: UNCERTAIN_FIELD_NAMES } },
  },
};

export function buildRequest({ systemPrompt, photoUrls, note }) {
  return {
    model: MODEL,
    // Adaptive thinking tokens count against max_tokens, so 1000 is too low on Sonnet 5.5.
    max_tokens: MAX_TOKENS,
    // The long, stable system prompt (taxonomy, WARM names, hazard rules) is cached.
    system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        ...photoUrls.map((url) => ({ type: 'image', source: { type: 'url', url } })),
        { type: 'text', text: `Supplier note: ${note || '(none)'}\nDraft the listing. Mark every estimate as estimated.` },
      ],
    }],
    // Set effort explicitly: the default is high. Thinking cannot be turned off with {type:'disabled'} (400).
    output_config: { effort: EFFORT, format: { type: 'json_schema', schema: LISTING_SCHEMA } },
  };
}

// Typed failure: the function returns 503 ai_unavailable and the UI offers "Fill in myself".
const fail = (kind, errors) => ({ ok: false, kind, httpStatus: 503, fallback: 'fill_in_myself', errors });

// Checks the schema cannot express. Returns { ok, draft, status, lowConfidence, uncertainFields }
// or a typed failure { ok:false, kind, httpStatus, fallback, errors }.
export function validateResponse(apiResponse, warmMaterials = WARM_MATERIALS) {
  // Check stop_reason BEFORE parsing: a refusal or a cut-off is not "bad JSON".
  if (apiResponse.stop_reason === 'refusal') return fail('refusal', ['model refused']);
  if (apiResponse.stop_reason === 'max_tokens') return fail('max_tokens', ['cut off (max_tokens)']);
  // content can hold thinking blocks too; the JSON is in the text block.
  const text = apiResponse.content?.find((b) => b.type === 'text')?.text;
  let d;
  try { d = JSON.parse(text); } catch { return fail('not_json', ['not JSON']); }
  const errors = [];
  if (!(d.confidence >= 0 && d.confidence <= 1)) errors.push('confidence must be 0..1');
  if (!(d.estimated_quantity > 0)) errors.push('quantity must be > 0');
  if (!(d.estimated_weight_lbs > 0)) errors.push('weight must be > 0');
  if (d.hazard_flag && !d.hazard_reason.trim()) errors.push('hazard_flag needs hazard_reason');
  if (!warmMaterials.includes(d.warm_material) && d.warm_material !== 'none') errors.push(`unknown WARM material: ${d.warm_material}`);
  if (!Array.isArray(d.uncertain_fields) || new Set(d.uncertain_fields).size !== d.uncertain_fields.length
    || d.uncertain_fields.some((f) => !UNCERTAIN_FIELD_NAMES.includes(f))) errors.push('uncertain_fields invalid');
  if (errors.length) return fail('invalid', errors);
  // Decision 0004: hazards never publish directly.
  const status = d.hazard_flag ? 'pending_review' : 'draft';
  return { ok: true, draft: d, status, lowConfidence: d.confidence < 0.6, uncertainFields: d.uncertain_fields };
}

// Rough cost check from the docs: image tokens = ceil(w/28) * ceil(h/28).
// Cache: a write costs 1.25x input, a read 0.05x (Sonnet 5.5). With low traffic most calls are writes,
// so 'write' is the default; do not assume the cached prompt is free.
// THINKING TOKENS ARE EXTRA AND NOT MEASURED HERE: they are billed as output tokens and depend on
// effort and the photo. Pass a measured `thinkingTokens` once you have real numbers from usage.
export function estimateCostUsd({ width, height, promptTokens = 300, outputTokens = 300, systemTokens = 1200,
  cache = 'write', thinkingTokens = 0, inPerM = 2, outPerM = 10 }) {
  const imageTokens = Math.ceil(width / 28) * Math.ceil(height / 28);
  const systemMultiplier = { write: 1.25, read: 0.05, none: 1 }[cache];
  if (systemMultiplier === undefined) throw new Error(`cache must be write, read or none, got ${cache}`);
  return ((imageTokens + promptTokens + systemTokens * systemMultiplier) * inPerM + (outputTokens + thinkingTokens) * outPerM) / 1e6;
}
