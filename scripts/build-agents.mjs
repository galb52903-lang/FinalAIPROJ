// Build step (Quinn): reads .claude/agents/*.md and knowledge/<agent>/** and writes, deterministically,
//   netlify/functions/_generated/agents.json         metadata for GET /api/agents (no file contents)
//   netlify/functions/_generated/agent-prompts.json  instructions + knowledge text for agent-chat / agent-propose
// Bundled with the agent functions (netlify.toml included_files), never written to public/ (docs/05).
// Idempotent: files are rewritten only when their content changes, and the output has no timestamps.
// Exits non-zero on any problem, so a broken agent file fails the Netlify build instead of the live console.
import { existsSync } from 'node:fs';
import { mkdir, readdir, readFile, writeFile } from 'node:fs/promises';
import path from 'node:path';
import { fileURLToPath, pathToFileURL } from 'node:url';

const ROOT = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..');
export const NAME_RE = /^[a-z0-9-]{2,64}$/; // same check as agent_proposals.agent in the database
export const MODEL_ALIASES = new Set(['opus', 'sonnet', 'haiku', 'fable', 'inherit']);
const KNOWLEDGE_EXT = new Set(['.md', '.mjs', '.js', '.json', '.sql', '.txt', '.yaml', '.yml', '.csv']);
export const MAX_KNOWLEDGE_BYTES = 300 * 1024; // per agent; keeps each prompt well inside the context window

export class AgentBuildError extends Error {}

// Minimal frontmatter reader for the fields we use: scalar `key: value` lines and `key:` + `- item` lists.
export function parseFrontmatter(text) {
  const m = /^---\r?\n([\s\S]*?)\r?\n---\r?\n?([\s\S]*)$/.exec(text);
  if (!m) throw new AgentBuildError('missing YAML frontmatter');
  const data = {};
  let listKey = null;
  for (const line of m[1].split(/\r?\n/)) {
    if (!line.trim() || line.trim().startsWith('#')) continue;
    const item = /^\s+-\s+(.*)$/.exec(line);
    if (item && listKey) { data[listKey].push(unquote(item[1])); continue; }
    const kv = /^([A-Za-z_][\w-]*):\s*(.*)$/.exec(line);
    if (!kv) throw new AgentBuildError(`cannot parse frontmatter line: ${line}`);
    if (kv[2] === '') { data[kv[1]] = []; listKey = kv[1]; } else { data[kv[1]] = unquote(kv[2]); listKey = null; }
  }
  return { data, body: m[2] };
}

function unquote(v) {
  const s = v.trim();
  if (s.startsWith('"') && s.endsWith('"')) {
    try { return JSON.parse(s); } catch { return s.slice(1, -1); }
  }
  if (s.startsWith("'") && s.endsWith("'")) return s.slice(1, -1).replace(/''/g, "'");
  return s;
}

// "## Personality" section text, without the heading.
export function personalityOf(body) {
  const m = /^##\s+Personality\s*$([\s\S]*?)(?=^##\s|\Z)/m.exec(body);
  return m ? m[1].trim() : '';
}

// "Your name is **Quinn**." -> "Quinn"; falls back to the agent name.
export function displayNameOf(body, name) {
  const m = /Your name is \*\*([^*\n]{1,40})\*\*/.exec(body);
  return m ? m[1].trim() : name;
}

async function listFiles(dir, base = dir) {
  if (!existsSync(dir)) return [];
  const out = [];
  for (const entry of (await readdir(dir, { withFileTypes: true })).sort((a, b) => (a.name < b.name ? -1 : a.name > b.name ? 1 : 0))) {
    if (entry.name.startsWith('.')) continue;
    const full = path.join(dir, entry.name);
    if (entry.isSymbolicLink()) continue;
    if (entry.isDirectory()) out.push(...(await listFiles(full, base)));
    else if (entry.isFile() && KNOWLEDGE_EXT.has(path.extname(entry.name))) out.push(path.relative(base, full).split(path.sep).join('/'));
  }
  return out;
}

export async function collectAgents(root = ROOT) {
  const agentsDir = path.join(root, '.claude', 'agents');
  if (!existsSync(agentsDir)) throw new AgentBuildError('.claude/agents does not exist');
  const files = (await readdir(agentsDir)).filter((f) => f.endsWith('.md')).sort();
  if (!files.length) throw new AgentBuildError('no agent files in .claude/agents');

  const agents = [];
  const prompts = {};
  for (const file of files) {
    const where = `.claude/agents/${file}`;
    let parsed;
    try { parsed = parseFrontmatter(await readFile(path.join(agentsDir, file), 'utf8')); } catch (e) {
      throw new AgentBuildError(`${where}: ${e.message}`);
    }
    const { data, body } = parsed;
    const name = data.name;
    if (typeof name !== 'string' || !NAME_RE.test(name)) throw new AgentBuildError(`${where}: name must match ${NAME_RE}`);
    if (`${name}.md` !== file) throw new AgentBuildError(`${where}: name "${name}" does not match the file name`);
    if (typeof data.description !== 'string' || !data.description.trim()) throw new AgentBuildError(`${where}: description is required`);
    const model = typeof data.model === 'string' && data.model ? data.model : 'inherit';
    if (!MODEL_ALIASES.has(model) && !/^claude-[a-z0-9-]+$/.test(model)) throw new AgentBuildError(`${where}: unknown model "${model}"`);

    const knowledgeRel = `knowledge/${name}`;
    const kFiles = await listFiles(path.join(root, knowledgeRel));
    const knowledge = [];
    let bytes = 0;
    for (const rel of kFiles) {
      const content = await readFile(path.join(root, knowledgeRel, rel), 'utf8');
      bytes += Buffer.byteLength(content);
      knowledge.push({ path: `${knowledgeRel}/${rel}`, content });
    }
    if (bytes > MAX_KNOWLEDGE_BYTES) throw new AgentBuildError(`${knowledgeRel}: ${bytes} bytes is over the ${MAX_KNOWLEDGE_BYTES}-byte prompt cap`);

    agents.push({
      name,
      display_name: displayNameOf(body, name),
      description: data.description.trim(),
      model_alias: model,
      personality: personalityOf(body),
      knowledge_path: `${knowledgeRel}/`,
      knowledge_files: knowledge.map((k) => k.path),
      skills: Array.isArray(data.skills) ? data.skills : [],
    });
    prompts[name] = { instructions: body.trim(), knowledge };
  }
  return { agents, prompts };
}

async function writeIfChanged(file, text) {
  const old = existsSync(file) ? await readFile(file, 'utf8') : null;
  if (old === text) return false;
  await writeFile(file, text);
  return true;
}

export async function buildAgents({ root = ROOT, log = console.log } = {}) {
  const { agents, prompts } = await collectAgents(root);
  const outDir = path.join(root, 'netlify', 'functions', '_generated');
  await mkdir(outDir, { recursive: true });
  const a = await writeIfChanged(path.join(outDir, 'agents.json'), JSON.stringify({ agents }, null, 2) + '\n');
  const p = await writeIfChanged(path.join(outDir, 'agent-prompts.json'), JSON.stringify(prompts) + '\n');
  log(`build-agents: ${agents.length} agents; agents.json ${a ? 'written' : 'unchanged'}, agent-prompts.json ${p ? 'written' : 'unchanged'}`);
  return { agents, prompts };
}

if (process.argv[1] && import.meta.url === pathToFileURL(process.argv[1]).href) {
  buildAgents().catch((e) => {
    console.error(`build-agents failed: ${e instanceof AgentBuildError ? e.message : e?.stack || e}`);
    process.exit(1);
  });
}
