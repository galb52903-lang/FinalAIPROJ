// Worked example: build the Claude request for photo-to-listing, and validate the answer.
// Run the tests: node --test knowledge/ai-material-identification-engineer/examples/identify.test.mjs
// Facts used (platform.claude.com docs, 2026-12-14):
// - structured output: output_config.format = { type: "json_schema", schema }
// - schemas need additionalProperties:false; numeric/length constraints are NOT supported -> check in code
// - prompt caching: cache_control {type:"ephemeral"}; min 512 tokens on the 5.5 models
// - image sources: base64 | url | file; recommended ~1568 px long edge

export const MODEL = process.env.CIRCLO_VISION_MODEL ?? 'claude-sonnet-5-5';

export const LISTING_SCHEMA = {
  type: 'object',
  additionalProperties: false,
  required: ['category', 'subtype', 'title', 'description', 'condition', 'estimated_quantity',
    'quantity_unit', 'estimated_weight_lbs', 'hazard_flag', 'hazard_reason', 'warm_material',
    'confidence', 'questions'],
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
    warm_material: { type: 'string' },
    confidence: { type: 'number' },
    questions: { type: 'array', items: { type: 'string' } },
  },
};

export function buildRequest({ systemPrompt, photoUrls, note }) {
  return {
    model: MODEL,
    max_tokens: 1000,
    // The long, stable system prompt (taxonomy, WARM names, hazard rules) is cached.
    system: [{ type: 'text', text: systemPrompt, cache_control: { type: 'ephemeral' } }],
    messages: [{
      role: 'user',
      content: [
        ...photoUrls.map((url) => ({ type: 'image', source: { type: 'url', url } })),
        { type: 'text', text: `Supplier note: ${note || '(none)'}\nDraft the listing. Mark every estimate as estimated.` },
      ],
    }],
    output_config: { format: { type: 'json_schema', schema: LISTING_SCHEMA } },
  };
}

// Checks the schema cannot express. Returns { ok, draft, errors, status }.
export function validateResponse(apiResponse, warmMaterials) {
  if (apiResponse.stop_reason === 'max_tokens') return { ok: false, errors: ['cut off (max_tokens)'] };
  const text = apiResponse.content?.find((b) => b.type === 'text')?.text;
  let d;
  try { d = JSON.parse(text); } catch { return { ok: false, errors: ['not JSON'] }; }
  const errors = [];
  if (!(d.confidence >= 0 && d.confidence <= 1)) errors.push('confidence must be 0..1');
  if (!(d.estimated_quantity > 0)) errors.push('quantity must be > 0');
  if (!(d.estimated_weight_lbs > 0)) errors.push('weight must be > 0');
  if (d.hazard_flag && !d.hazard_reason.trim()) errors.push('hazard_flag needs hazard_reason');
  if (!warmMaterials.includes(d.warm_material) && d.warm_material !== 'none') errors.push(`unknown WARM material: ${d.warm_material}`);
  if (errors.length) return { ok: false, errors };
  // Decision 0004: hazards never publish directly.
  const status = d.hazard_flag ? 'pending_review' : 'draft';
  return { ok: true, draft: d, status, lowConfidence: d.confidence < 0.6 };
}

// Rough cost check from the docs: image tokens = ceil(w/28) * ceil(h/28).
export function estimateCostUsd({ width, height, promptTokens = 300, outputTokens = 300, inPerM = 2, outPerM = 10 }) {
  const imageTokens = Math.ceil(width / 28) * Math.ceil(height / 28);
  return ((imageTokens + promptTokens) * inPerM + outputTokens * outPerM) / 1e6;
}
