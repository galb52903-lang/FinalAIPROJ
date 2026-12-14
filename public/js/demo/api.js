// Stand-in answers for /api/* in setup mode (no Supabase, so the real functions cannot verify anyone).
// Shapes match the real functions in netlify/functions/. No Claude, GitHub, BLS or Open-Meteo call is made.
import { demoTables } from './client.js';
import { PLACES } from './data.js';

const wait = (ms) => new Promise((r) => setTimeout(r, ms));

function haversineMi(a, b) {
  const R = 3958.8, rad = (d) => (d * Math.PI) / 180;
  const dLat = rad(b.lat - a.lat), dLon = rad(b.lon - a.lon);
  const h = Math.sin(dLat / 2) ** 2 + Math.cos(rad(a.lat)) * Math.cos(rad(b.lat)) * Math.sin(dLon / 2) ** 2;
  return 2 * R * Math.asin(Math.sqrt(h));
}

// Rough tonnes of CO2e avoided per short ton reused (illustrative only).
const CO2E_PER_TON = { 'Dimensional Lumber': 0.25, 'Structural Steel': 1.6, 'Corrugated Containers': 3.1, HDPE: 0.9, 'Clay Bricks': 0.05,
  'Copper Wire': 4.5, 'Medium-density Fiberboard': 0.4, 'Aluminum Ingot': 8.9, PET: 1.1, Drywall: 0.2, 'Wood Flooring': 0.6, 'Mixed Metals': 2.5 };

function geocode({ query }) {
  const q = String(query || '').trim().toLowerCase();
  const hit = PLACES.find(([k]) => q === k || q.startsWith(k) || k.startsWith(q));
  const [, lat, lon, label] = hit || PLACES[1];
  return { query, lat, lon, label: hit ? label : `${query} (demo: shown near Miami)`, cached: true };
}

function match({ need_id, limit = 20 }) {
  const t = demoTables();
  const need = t.needs.find((n) => n.id === need_id);
  if (!need) throw Object.assign(new Error('That need was not found.'), { status: 404 });
  const origin = t.businesses.find((b) => b.id === need.business_id);
  const results = t.listings
    .filter((l) => l.status === 'published' && l.business_id !== need.business_id && l.category === need.category)
    .map((l) => {
      const distance_mi = Math.round(haversineMi(origin, l) * 10) / 10;
      const inRange = distance_mi <= (need.max_distance_mi || 50);
      const budgetOk = need.budget == null || l.price == null || l.price <= need.budget;
      const score = Math.max(35, Math.min(98, Math.round(92 - distance_mi * 0.8 - (budgetOk ? 0 : 18) - (inRange ? 0 : 25))));
      const reasons = [
        `Same category: ${l.category.replace('_', ' ')}`,
        `${distance_mi} mi away${inRange ? ', within your range' : ', a bit far'}`,
        budgetOk ? 'Within your budget' : 'Above your budget',
      ];
      const tons = (l.weight_lbs || 0) / 2000;
      const f = CO2E_PER_TON[l.warm_material];
      return {
        listing_id: l.id, title: l.title, category: l.category, quantity: l.quantity, unit: l.unit,
        price: l.price, price_unit: l.price_unit, distance_mi, score, reasons,
        price_insight: { label: ['Below typical', 'Typical price', 'Prices rising'][l.id.charCodeAt(2) % 3] },
        co2e_avoided_t: f && tons ? Math.round(f * tons * 100) / 100 : null,
      };
    })
    .sort((a, b) => b.score - a.score)
    .slice(0, limit);
  return { need_id, origin: { lat: origin.lat, lon: origin.lon }, results };
}

const DRAFTS = [
  { category: 'metal', subtype: 'steel offcuts', title: 'Mild steel plate offcuts, 1/4 in', description: 'Assorted mild steel plate offcuts from CNC cutting, mostly 1–3 ft pieces. Light mill scale, no coatings.', condition: 'used_good', estimated_quantity: 750, quantity_unit: 'lbs', estimated_weight_lbs: 750, warm_material: 'Structural Steel', confidence: 0.88 },
  { category: 'wood', subtype: 'pallets', title: 'Used 48×40 wood pallets', description: 'Stack of standard GMA wood pallets in good condition. A few boards need repair.', condition: 'used_good', estimated_quantity: 40, quantity_unit: 'pieces', estimated_weight_lbs: 1600, warm_material: 'Dimensional Lumber', confidence: 0.91 },
  { category: 'plastic', subtype: 'HDPE crates', title: 'Stackable HDPE crates', description: 'Grey HDPE stacking crates, clean and undamaged. Suitable for storage or parts handling.', condition: 'like_new', estimated_quantity: 120, quantity_unit: 'pieces', estimated_weight_lbs: 480, warm_material: 'HDPE', confidence: 0.84 },
];
let draftTurn = 0;
async function identify() {
  await wait(1800);
  const d = DRAFTS[draftTurn++ % DRAFTS.length];
  return {
    draft: { ...d, hazard_flag: false, hazard_reason: '', questions: ['Do you have the exact dimensions?', 'Is loading equipment available at pickup?'], uncertain_fields: ['estimated_quantity'] },
    status: 'draft', lowConfidence: false,
  };
}

async function agents() {
  const res = await fetch('/data/demo-agents.json', { cache: 'no-store' });
  const list = res.ok ? (await res.json()).agents : [];
  const ids = { sonnet: 'claude-sonnet-5-5', opus: 'claude-opus-5-5', haiku: 'claude-haiku-5-5' };
  const used = demoTables().agent_proposals.filter((p) => p.status === 'committed').length;
  return { agents: list.map((a) => ({ ...a, model_id: ids[a.model_alias] || a.model_alias })), approvals_used: used, approvals_limit: 12 };
}

function chat({ agent, messages }) {
  const last = [...(messages || [])].reverse().find((m) => m.role === 'user');
  const asked = typeof last?.content === 'string' ? last.content : 'your question';
  const reply = `This is the demo, so I'm not connected to Claude yet. In the live app I'd answer as the ${agent} agent, `
    + `using my own model and the notes in my knowledge folder.\n\nYou asked: “${asked.slice(0, 200)}”.\n\n`
    + 'Once ANTHROPIC_API_KEY is set in Netlify, this chat streams a real reply, and you can ask me to propose a code change that you approve before it is committed to GitHub.';
  const enc = new TextEncoder();
  const words = reply.split(/(\s+)/);
  const body = new ReadableStream({
    async start(ctrl) {
      for (let i = 0; i < words.length; i += 3) {
        ctrl.enqueue(enc.encode(`event: text\ndata: ${JSON.stringify({ text: words.slice(i, i + 3).join('') })}\n\n`));
        await wait(25);
      }
      ctrl.enqueue(enc.encode(`event: done\ndata: ${JSON.stringify({ stop_reason: 'end_turn' })}\n\n`));
      ctrl.close();
    },
  });
  return new Response(body, { status: 200, headers: { 'content-type': 'text/event-stream' } });
}

function propose({ proposal_id }) {
  const p = demoTables().agent_proposals.find((x) => x.id === proposal_id);
  if (!p) return null;
  p.status = 'running';
  setTimeout(() => {
    const line = String(p.request || 'Demo change').replace(/\s+/g, ' ').slice(0, 120);
    p.diff = `Summary: ${line}\n\n--- a/docs/demo-notes.md\n+++ b/docs/demo-notes.md\n@@ -1,3 +1,5 @@\n # Demo notes\n \n-This file lists changes proposed in the demo.\n+This file lists changes proposed in the demo.\n+\n+- ${line}\n`;
    p.status = 'ready';
    p.updated_at = new Date().toISOString();
  }, 4000);
  return null;
}

function approve({ proposal_id }) {
  const p = demoTables().agent_proposals.find((x) => x.id === proposal_id);
  if (!p) throw Object.assign(new Error('This proposal changed. Reload the list.'), { status: 409 });
  p.status = 'committed';
  p.commit_sha = Array.from({ length: 40 }, () => '0123456789abcdef'[Math.floor(Math.random() * 16)]).join('');
  p.updated_at = new Date().toISOString();
  return { proposal_id, commit_sha: p.commit_sha, approvals_used: demoTables().agent_proposals.filter((x) => x.status === 'committed').length };
}

const HANDLERS = {
  '/api/geocode': geocode,
  '/api/match': match,
  '/api/identify-material': identify,
  '/api/agents': agents,
  '/api/agent-chat': chat,
  '/api/agent-propose': propose,
  '/api/agent-approve': approve,
  '/api/refresh-prices': () => ({ rows_upserted: 0, series_count: 10, fetched_at: new Date().toISOString(), missing_series: [] }),
};

/** Same contract as apiFetch: resolves to the JSON body (or the Response when raw), or throws an ApiError-like error. */
export async function demoApiFetch(path, { body, raw = false } = {}, ApiError) {
  const fn = HANDLERS[path];
  if (!fn) throw new ApiError('That isn’t available in the demo.', { status: 503, code: 'unavailable' });
  await wait(250);
  try {
    const out = await fn(body || {});
    if (raw && !(out instanceof Response)) return new Response(JSON.stringify(out), { status: 200 });
    return out;
  } catch (err) {
    throw new ApiError(err.message || 'Something went wrong.', { status: err.status || 500, code: 'error' });
  }
}
