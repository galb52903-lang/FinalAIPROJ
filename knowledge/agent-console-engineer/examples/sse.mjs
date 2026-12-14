// Worked example: turn a Claude streaming response (server-sent events) into text.
// Event order (platform.claude.com streaming docs): message_start, then per block
// content_block_start / content_block_delta... / content_block_stop, then message_delta, message_stop.
// `ping` can appear anywhere; `error` can arrive mid-stream.
export async function* textFromSse(chunks) {
  let buffer = '';
  for await (const chunk of chunks) {
    buffer += chunk;
    let i;
    while ((i = buffer.indexOf('\n\n')) !== -1) {
      const frame = buffer.slice(0, i);
      buffer = buffer.slice(i + 2);
      const data = frame.split('\n').filter((l) => l.startsWith('data:')).map((l) => l.slice(5).trim()).join('');
      if (!data) continue;
      const evt = JSON.parse(data);
      if (evt.type === 'error') throw new Error(evt.error?.message ?? 'stream error');
      if (evt.type === 'content_block_delta' && evt.delta.type === 'text_delta') yield evt.delta.text;
      if (evt.type === 'message_delta' && evt.delta.stop_reason === 'max_tokens') yield '\n[Reply cut off: ask to continue]';
    }
  }
}
