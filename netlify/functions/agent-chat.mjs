// POST /api/agent-chat (Quinn). Streaming function, 60 s limit. Super admin only; 50 turns a day
// (bump_ai_usage('agent_chat'), decision 0012); AGENTS_ENABLED=false -> 503.
// Each agent answers with its own instructions, its own knowledge folder and its own model.
// Request {agent, messages:[{role, content}] <= 40, <= 100 KB}. Response text/event-stream:
//   event: text  {text}    event: done {stop_reason}    event: error {error, message}
// Errors before the stream starts are JSON. Only text deltas are forwarded; the API key stays here.
import { error, pgError, readJson, requireMethod, stream } from './_lib/http.mjs';
import { agentsLoader } from './_lib/agents-loader.mjs';
import { requestSettings } from './_lib/models.mjs';
import { anthropicClient, classifyClaudeError, systemBlocks, validateChatMessages } from './_lib/claude.mjs';

export const DAILY_CHAT_LIMIT = 50;
export const DEADLINE_MS = 50_000; // leave headroom under Netlify's 60 s

const enc = new TextEncoder();
export const sseFrame = (event, data) => enc.encode(`event: ${event}\ndata: ${JSON.stringify(data)}\n\n`);

export function makeHandler({ guard, loader, claude, deadlineMs = DEADLINE_MS }) {
  return async function handler(req) {
    // Auth first; the daily counter is bumped only after the request is known to be valid (security review).
    const g = await guard(req, { role: 'super_admin', agent: true });
    if (g.error) return g.error;
    const bad = requireMethod(req, 'POST');
    if (bad) return bad;
    const r = await readJson(req, { maxBytes: 100 * 1024 });
    if (r.error) return r.error;

    let agent;
    try { agent = loader().get(r.body.agent); } catch { return error(503, 'unavailable', 'The agent list is not available.'); }
    if (!agent) return error(404, 'not_found', 'No agent with that name.');
    const v = validateChatMessages(r.body.messages);
    if (v.problem) return error(400, 'bad_request', v.problem);
    const { data: count, error: bumpErr } = await g.supabase.rpc('bump_ai_usage', { p_kind: 'agent_chat' });
    if (bumpErr) return bumpErr.code ? pgError(bumpErr) : error(503, 'unavailable', 'We can’t check your usage right now. Try again in a moment.');
    if (count > DAILY_CHAT_LIMIT) return error(429, 'rate_limited', `You’ve reached today’s limit (${DAILY_CHAT_LIMIT}). Try again tomorrow.`);

    const { betas, ...settings } = requestSettings(agent.model_id, 'chat');
    const abort = new AbortController();
    const timer = setTimeout(() => abort.abort(), deadlineMs);
    let iterator;
    let first;
    try {
      const client = await claude();
      const s = client.beta.messages.stream(
        { ...settings, ...(betas ? { betas } : {}), system: systemBlocks(agent, 'chat'), messages: v.messages },
        { signal: abort.signal },
      );
      iterator = s[Symbol.asyncIterator]();
      first = await iterator.next(); // surfaces auth, rate-limit and 5xx errors as JSON, before streaming
    } catch (err) {
      clearTimeout(timer);
      const c = classifyClaudeError(err);
      return error(c.status === 504 ? 502 : c.status, c.code === 'timeout' ? 'upstream_error' : c.code, c.message);
    }

    let stopReason = null;
    const body = new ReadableStream({
      async pull(controller) {
        try {
          let step = first;
          first = null;
          for (;;) {
            if (!step) step = await iterator.next();
            if (step.done) break;
            const evt = step.value;
            step = null;
            if (evt.type === 'content_block_delta' && evt.delta?.type === 'text_delta' && evt.delta.text) {
              controller.enqueue(sseFrame('text', { text: evt.delta.text }));
              return; // let the consumer pull the next chunk
            }
            if (evt.type === 'message_delta' && evt.delta?.stop_reason) stopReason = evt.delta.stop_reason;
          }
          controller.enqueue(sseFrame('done', { stop_reason: stopReason ?? 'end_turn' }));
        } catch (err) {
          if (abort.signal.aborted) controller.enqueue(sseFrame('done', { stop_reason: 'timeout' }));
          else {
            const c = classifyClaudeError(err);
            controller.enqueue(sseFrame('error', { error: c.code, message: c.message }));
          }
        }
        clearTimeout(timer);
        controller.close();
      },
      cancel() { // the browser pressed Stop or left the page
        clearTimeout(timer);
        abort.abort();
      },
    });
    return stream(body);
  };
}

let real;
export default async (req, context) => {
  real ??= makeHandler({ guard: (await import('./_lib/guard.mjs')).guard, loader: agentsLoader, claude: anthropicClient });
  return real(req, context);
};
