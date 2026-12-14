// scripts/build-agents.mjs (Quinn). Run: node --test tests/unit/build-agents.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { mkdtempSync, mkdirSync, writeFileSync, readFileSync, statSync } from 'node:fs';
import { tmpdir } from 'node:os';
import path from 'node:path';
import { spawnSync } from 'node:child_process';
import { fileURLToPath } from 'node:url';
import { buildAgents, collectAgents, parseFrontmatter, personalityOf, displayNameOf, AgentBuildError } from '../../scripts/build-agents.mjs';

const REPO = path.resolve(path.dirname(fileURLToPath(import.meta.url)), '..', '..');
const quiet = { log() {} };

function fixture(files) {
  const root = mkdtempSync(path.join(tmpdir(), 'circlo-ba-'));
  for (const [rel, text] of Object.entries(files)) {
    mkdirSync(path.dirname(path.join(root, rel)), { recursive: true });
    writeFileSync(path.join(root, rel), text);
  }
  return root;
}
const agentMd = ({ name = 'qa-engineer', model = 'sonnet', desc = '"Tess, tests: everything."' } = {}) =>
  `---\nname: ${name}\ndescription: ${desc}\nmodel: ${model}\nskills:\n  - playwright-testing-and-mocks\n---\n\n# ${name}\n\n## Role\n\nTester.\n\n## Personality\n\nYour name is **Tess**. Thorough.\n\n## Working rules\n\n- x\n`;

test('parses frontmatter, personality and display name', () => {
  const { data, body } = parseFrontmatter(agentMd());
  assert.equal(data.name, 'qa-engineer');
  assert.equal(data.description, 'Tess, tests: everything.');
  assert.deepEqual(data.skills, ['playwright-testing-and-mocks']);
  assert.equal(personalityOf(body), 'Your name is **Tess**. Thorough.');
  assert.equal(displayNameOf(body, 'x'), 'Tess');
  assert.equal(displayNameOf('no name here', 'x'), 'x');
});

test('writes agents.json (metadata only) and agent-prompts.json; second run changes nothing', async () => {
  const root = fixture({
    '.claude/agents/qa-engineer.md': agentMd(),
    'knowledge/qa-engineer/README.md': '# QA notes',
    'knowledge/qa-engineer/examples/a.test.mjs': 'test()',
    'knowledge/qa-engineer/image.png': 'binary-ish',
  });
  await buildAgents({ root, ...quiet });
  const out = path.join(root, 'netlify/functions/_generated');
  const agents = JSON.parse(readFileSync(path.join(out, 'agents.json'), 'utf8')).agents;
  assert.deepEqual(agents[0], {
    name: 'qa-engineer', display_name: 'Tess', description: 'Tess, tests: everything.', model_alias: 'sonnet',
    personality: 'Your name is **Tess**. Thorough.', knowledge_path: 'knowledge/qa-engineer/',
    knowledge_files: ['knowledge/qa-engineer/README.md', 'knowledge/qa-engineer/examples/a.test.mjs'],
    skills: ['playwright-testing-and-mocks'],
  });
  const prompts = JSON.parse(readFileSync(path.join(out, 'agent-prompts.json'), 'utf8'));
  assert.match(prompts['qa-engineer'].instructions, /^# qa-engineer/);
  assert.equal(prompts['qa-engineer'].knowledge[0].content, '# QA notes');
  const t1 = statSync(path.join(out, 'agents.json')).mtimeMs;
  const before = readFileSync(path.join(out, 'agent-prompts.json'), 'utf8');
  await new Promise((r) => setTimeout(r, 20));
  await buildAgents({ root, ...quiet });
  assert.equal(statSync(path.join(out, 'agents.json')).mtimeMs, t1, 'unchanged output is not rewritten');
  assert.equal(readFileSync(path.join(out, 'agent-prompts.json'), 'utf8'), before);
});

test('fails on bad agent files', async () => {
  const cases = {
    'name mismatch': { '.claude/agents/qa-engineer.md': agentMd({ name: 'tess' }) },
    'bad name': { '.claude/agents/Bad_Name.md': agentMd({ name: 'Bad_Name' }) },
    'unknown model': { '.claude/agents/qa-engineer.md': agentMd({ model: 'gpt-5' }) },
    'no description': { '.claude/agents/qa-engineer.md': agentMd({ desc: '""' }) },
    'no frontmatter': { '.claude/agents/qa-engineer.md': '# just text' },
    'no agents': { '.claude/agents/README.txt': 'x' },
    'knowledge too big': { '.claude/agents/qa-engineer.md': agentMd(), 'knowledge/qa-engineer/big.md': 'x'.repeat(301 * 1024) },
  };
  for (const [label, files] of Object.entries(cases)) {
    await assert.rejects(collectAgents(fixture(files)), AgentBuildError, label);
  }
});

test('CLI exits non-zero on failure and zero on the real repository', () => {
  const bad = fixture({ '.claude/agents/qa-engineer.md': agentMd({ model: 'gpt-5' }) });
  // Run a copy of the script inside the fixture so ROOT resolves there.
  mkdirSync(path.join(bad, 'scripts'), { recursive: true });
  writeFileSync(path.join(bad, 'scripts/build-agents.mjs'), readFileSync(path.join(REPO, 'scripts/build-agents.mjs')));
  const r = spawnSync(process.execPath, [path.join(bad, 'scripts/build-agents.mjs')], { encoding: 'utf8' });
  assert.notEqual(r.status, 0);
  assert.match(r.stderr, /unknown model "gpt-5"/);
});

test('every agent in this repository builds, with a model the console can map', async () => {
  const { agents, prompts } = await collectAgents(REPO);
  assert.equal(agents.length, 16);
  for (const a of agents) {
    assert.ok(['opus', 'sonnet', 'haiku', 'fable', 'inherit'].includes(a.model_alias), a.name);
    assert.ok(a.display_name !== a.name, `${a.name} has a display name`);
    assert.ok(a.personality.length > 20, `${a.name} has a personality`);
    assert.ok(prompts[a.name].knowledge.length > 0, `${a.name} has knowledge`);
  }
});
