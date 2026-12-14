// Worked example: a cheap keyword pre-screen that runs BEFORE and AFTER the AI.
// It never approves anything; it can only push a listing to pending_review (decision 0004).
// Categories follow EPA RCRA basics: listed wastes (F, K, P, U lists, 40 CFR part 261),
// characteristic wastes (ignitability, corrosivity, reactivity, toxicity) and universal wastes.
export const PROHIBITED = [
  { reason: 'Chemicals or solvents', words: ['solvent', 'thinner', 'acetone', 'chemical', 'acid', 'caustic', 'bleach'] },
  { reason: 'Unknown container contents', words: ['drum', 'drums', 'tote of', 'unknown liquid', 'barrel'] },
  { reason: 'Batteries (universal waste)', words: ['battery', 'batteries', 'lithium', 'lead-acid'] },
  { reason: 'Mercury lamps or devices (universal waste)', words: ['fluorescent', 'mercury', 'cfl', 'thermostat'] },
  { reason: 'Aerosol cans', words: ['aerosol', 'spray can'] },
  { reason: 'Pesticides', words: ['pesticide', 'herbicide', 'insecticide'] },
  { reason: 'Possible asbestos', words: ['asbestos', 'vermiculite', '9x9 tile', 'popcorn ceiling'] },
  { reason: 'Lead paint or treated wood', words: ['lead paint', 'creosote', 'railroad tie', 'cca treated'] },
  { reason: 'Oily or contaminated', words: ['oily', 'used oil', 'contaminated', 'sludge'] },
  { reason: 'Medical waste', words: ['medical waste', 'sharps', 'syringe'] },
  { reason: 'Electronics', words: ['monitor', 'crt', 'circuit board', 'e-waste'] },
];

export function prescreen(text) {
  const t = ` ${text.toLowerCase().replace(/[^a-z0-9x\- ]/g, ' ')} `;
  const reasons = PROHIBITED.filter((p) => p.words.some((w) => t.includes(` ${w} `) || t.includes(` ${w}s `))).map((p) => p.reason);
  return { needsReview: reasons.length > 0, reasons };
}

// The final status combines the declaration, the AI flag and the pre-screen. Any doubt -> review.
export function decideStatus({ declared, aiHazard, text }) {
  if (!declared) return { status: 'blocked', why: 'The "not hazardous waste" declaration is required' };
  const p = prescreen(text);
  if (aiHazard || p.needsReview) return { status: 'pending_review', why: p.reasons.join('; ') || 'AI hazard flag' };
  return { status: 'published', why: '' };
}
