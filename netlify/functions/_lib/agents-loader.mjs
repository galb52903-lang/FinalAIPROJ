// Loads the files written by scripts/build-agents.mjs. They are bundled with the agent functions through
// netlify.toml `included_files`. Where they land at runtime is UNVERIFIED (not stated in the Netlify pages
// read), so several roots are tried: an explicit dir, the bundle's own folder and its parents, the task
// root and the working directory. The first deploy log / a smoke test of GET /api/agents confirms it.
import { existsSync, readFileSync } from 'node:fs';
import path from 'node:path';
import { fileURLToPath } from 'node:url';
import { resolveModel } from './models.mjs';

const REL = path.join('netlify', 'functions', '_generated');

export function findGeneratedDir(env = process.env) {
  const candidates = [];
  if (env.CIRCLO_GENERATED_DIR) candidates.push(env.CIRCLO_GENERATED_DIR);
  try {
    let dir = path.dirname(fileURLToPath(import.meta.url));
    for (let i = 0; i < 6; i += 1) {
      candidates.push(path.join(dir, '_generated'), path.join(dir, REL));
      dir = path.dirname(dir);
    }
  } catch { /* import.meta.url not a file URL */ }
  for (const root of [env.LAMBDA_TASK_ROOT, process.cwd()]) if (root) candidates.push(path.join(root, REL));
  return candidates.find((d) => existsSync(path.join(d, 'agents.json'))) ?? null;
}

export function makeAgentsLoader({ dir } = {}) {
  let cache = null;
  function load() {
    if (cache) return cache;
    const d = dir ?? findGeneratedDir();
    if (!d) throw new Error('agents.json not found: did scripts/build-agents.mjs run?');
    const { agents } = JSON.parse(readFileSync(path.join(d, 'agents.json'), 'utf8'));
    const prompts = JSON.parse(readFileSync(path.join(d, 'agent-prompts.json'), 'utf8'));
    const byName = new Map(agents.map((a) => [a.name, a]));
    cache = { agents, prompts, byName };
    return cache;
  }
  return {
    /** Public list for GET /api/agents: metadata only, plus the resolved model ID. */
    list() {
      return load().agents.map((a) => {
        const m = resolveModel(a.model_alias);
        return {
          name: a.name, display_name: a.display_name, description: a.description,
          model_alias: a.model_alias, model_id: m.id, personality: a.personality,
          knowledge_path: a.knowledge_path, knowledge_files: a.knowledge_files,
        };
      });
    },
    /** One agent with its prompt material, or null. Only names from the build are accepted. */
    get(name) {
      if (typeof name !== 'string') return null;
      const { byName, prompts } = load();
      const a = byName.get(name);
      if (!a || !Object.hasOwn(prompts, name)) return null;
      return { ...a, model_id: resolveModel(a.model_alias).id, ...prompts[name] };
    },
  };
}

let shared;
export const agentsLoader = () => (shared ??= makeAgentsLoader());
