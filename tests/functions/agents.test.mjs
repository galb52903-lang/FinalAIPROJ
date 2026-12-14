// GET /api/agents (Quinn). Run: node --test tests/functions/agents.test.mjs
import test from 'node:test';
import assert from 'node:assert/strict';
import { makeHandler } from '../../netlify/functions/agents.mjs';
import { makeRequest, readResponse, expectError } from '../helpers/fake-request.mjs';
import { ADMIN, USER, fakeDb, fakeGuard, fakeLoader } from './agent-fakes.mjs';

const setup = (env = {}) => {
  const db = fakeDb({ rpc: { approvals_used_this_month: () => 7 } });
  return makeHandler({ guard: fakeGuard(db, { env }), loader: fakeLoader() });
};
const get = (token) => makeRequest('/api/agents', { method: 'GET', token });

test('401 without a token, 401 with a bad token', async () => {
  await expectError(await setup()(get()), 401, 'unauthenticated');
  await expectError(await setup()(get('nope')), 401, 'unauthenticated');
});

test('403 for a signed-in user who is not super_admin', async () => {
  await expectError(await setup()(get(USER)), 403, 'forbidden');
});

test('503 when AGENTS_ENABLED=false', async () => {
  await expectError(await setup({ AGENTS_ENABLED: 'false' })(get(ADMIN)), 503, 'unavailable');
});

test('405 for POST', async () => {
  await expectError(await setup()(makeRequest('/api/agents', { token: ADMIN, body: {} })), 405, 'method_not_allowed');
});

test('200: agents with model IDs from models.mjs, no prompt contents, approvals counter', async () => {
  const { status, body, headers } = await readResponse(await setup()(get(ADMIN)));
  assert.equal(status, 200);
  assert.equal(headers.get('cache-control'), 'no-store');
  assert.deepEqual(body.agents.map((a) => [a.name, a.display_name, a.model_alias, a.model_id]), [
    ['agent-console-engineer', 'Quinn', 'opus', 'claude-opus-5-5'],
    ['api-integration-expert', 'Remy', 'haiku', 'claude-haiku-5-5'],
  ]);
  assert.equal(body.approvals_used, 7);
  assert.equal(body.approvals_limit, 12);
  assert.ok(!JSON.stringify(body).includes('Quinn instructions'), 'instructions are never sent to the browser');
});

test('503 when agents.json is missing', async () => {
  const db = fakeDb();
  const h = makeHandler({ guard: fakeGuard(db), loader: () => ({ list() { throw new Error('missing'); } }) });
  await expectError(await h(get(ADMIN)), 503, 'unavailable');
});
