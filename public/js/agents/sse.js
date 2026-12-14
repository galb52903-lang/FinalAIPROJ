// Agent chat stream (Quinn). Reads the text/event-stream from /api/agent-chat.
//   streamChat({ agent, messages, signal, onText }) -> { stop_reason }
// Frames: event: text {text} | event: done {stop_reason} | event: error {error, message}.
// api.js is imported lazily so the pure helpers here load in node tests without the vendored client.
export class StreamError extends Error {
  constructor(message, code, status = 502) { super(message); this.name = 'StreamError'; this.code = code; this.status = status; }
}

/** Splits buffered SSE text into complete frames: returns { frames: [{event, data}], rest }. Pure. */
export function parseSseFrames(buffer) {
  const frames = [];
  const text = buffer.replace(/\r\n/g, '\n');
  let start = 0;
  let i;
  while ((i = text.indexOf('\n\n', start)) !== -1) {
    const raw = text.slice(start, i);
    start = i + 2;
    let event = 'message';
    const data = [];
    for (const line of raw.split('\n')) {
      if (line.startsWith('event:')) event = line.slice(6).trim();
      else if (line.startsWith('data:')) data.push(line.slice(5).replace(/^ /, ''));
    }
    if (!data.length) continue;
    let parsed;
    try { parsed = JSON.parse(data.join('\n')); } catch { continue; }
    frames.push({ event, data: parsed });
  }
  return { frames, rest: text.slice(start) };
}

export async function streamChat({ agent, messages, signal, onText }, { apiFetch } = {}) {
  apiFetch ??= (await import('../api.js')).apiFetch;
  const res = await apiFetch('/api/agent-chat', { body: { agent, messages }, signal, raw: true });
  const reader = res.body.getReader();
  const decoder = new TextDecoder();
  let buffer = '';
  let stopReason = null;
  for (;;) {
    const { done, value } = await reader.read();
    if (done) break;
    buffer += decoder.decode(value, { stream: true });
    const { frames, rest } = parseSseFrames(buffer);
    buffer = rest;
    for (const f of frames) {
      if (f.event === 'text' && typeof f.data.text === 'string') onText?.(f.data.text);
      else if (f.event === 'done') stopReason = f.data.stop_reason ?? 'end_turn';
      else if (f.event === 'error') throw new StreamError(f.data.message || 'The agent stopped with an error.', f.data.error || 'upstream_error');
    }
  }
  if (!stopReason) throw new StreamError('The reply was interrupted. Try again.', 'interrupted');
  return { stop_reason: stopReason };
}

/** Short notice to show under a reply for each stop reason, or null. */
export function stopNotice(stopReason) {
  return {
    max_tokens: 'Reply cut off. Ask the agent to continue.',
    timeout: 'Reply cut off at the one-minute limit. Ask the agent to continue.',
    refusal: 'The agent declined to answer this.',
  }[stopReason] ?? null;
}
