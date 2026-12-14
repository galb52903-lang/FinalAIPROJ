# Claude API for the Agent Console: streaming, tool use, models

> Sources: https://platform.claude.com/docs/en/build-with-claude/streaming · https://platform.claude.com/docs/en/agents-and-tools/tool-use/overview · checked against the Claude API reference bundled with Claude Code · Retrieved 2026-12-14

## Streaming (chat in the Agents page)

The server-sent events arrive in this order:

| Event | Meaning |
| --- | --- |
| `message_start` | Message metadata |
| `content_block_start` | A text or tool_use block starts |
| `content_block_delta` | `text_delta` (text), or `input_json_delta` (tool input) |
| `content_block_stop` | The block is done |
| `message_delta` | `stop_reason` and usage |
| `message_stop` | End |

- **The `agent-chat` function re-streams only the text deltas** to the browser as SSE (see `examples/sse.mjs`). The Anthropic key stays on the server.
- **A Netlify streaming function** can return up to 20 MB but still has the **60 s** execution limit. Long proposal runs go to the `agent-propose` *background* function (15 min). Its result is stored in Supabase and the browser polls for it.
- **The SDK has a `stream.finalMessage()` helper.** Use it instead of reassembling events by hand when the deltas are not needed.

## Tool use (proposals)

- **The agent proposes changes through one tool,** `propose_changes`, with `strict: true` and an input schema of `{summary, files:[{path, content}]}` using `additionalProperties: false`.
- **Forced `tool_choice` (`any`/`tool`) returns 400 on Opus 5.5 and Sonnet 5.5.** Use `auto` and say in the system prompt "When you change files, call propose_changes."
- **Check whether a call was actually made.**
- **Parallel tool calls:** return *all* `tool_result` blocks in one user message. A failed tool returns `is_error: true`.
- **Parse tool input with `JSON.parse`.** Never string-match it.
- **The tool only records a proposal.** It never commits. Committing happens only after the super admin clicks **Approve**, and the server re-checks:
  - the user's role,
  - the allow-list,
  - file count and size limits.

  OWASP LLM: validate tool calls against the user's permissions outside the model.

## Models

- **Chat and proposals: `claude-opus-5-5`** ($4 / $20 per million tokens).
  - Thinking cannot be disabled; control cost with `output_config.effort`.
  - The default effort is `medium`. Set it explicitly.
- **Cheap summaries:** `claude-haiku-5-5`.
- **Rate limiting:**
  - a Circlo-side per-user limit in Supabase (decision 0006 covers the AI identification limit; the agent limits are in docs/05);
  - a monthly spend cap in the Anthropic Console. A 429 with `enforced_spend_limit_reached` means that cap was reached.
