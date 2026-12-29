import test from 'node:test';
import assert from 'node:assert/strict';
import { spawnSync } from 'node:child_process';
import { mkdtempSync, readFileSync, rmSync } from 'node:fs';
import { tmpdir } from 'node:os';
import { join } from 'node:path';
import { fileURLToPath } from 'node:url';
import { fixtures } from '../example/fixtures.mjs';
import { runStudio, verifyReport } from '../example/studio.mjs';
import { loadModel } from '../plan-tasks.mjs';

const cli = fileURLToPath(new URL('../example/run.mjs', import.meta.url));
const planner = fileURLToPath(new URL('../plan-tasks.mjs', import.meta.url));
const env = { PATH: process.env.PATH, SystemRoot: process.env.SystemRoot };

test('xAI defaults, explicit overrides and alternate providers', async t => {
  const keys = ['PLANNER_PROVIDER', 'PLANNER_MODEL', 'XAI_API_KEY'];
  for (const key of keys) {
    const original = process.env[key];
    t.after(() => {
      if (original === undefined) delete process.env[key];
      else process.env[key] = original;
    });
    delete process.env[key];
  }
  await assert.rejects(loadModel(), /XAI_API_KEY/);
  process.env.XAI_API_KEY = 'test-key';
  assert.equal((await loadModel()).modelId, 'grok-4.7');
  process.env.PLANNER_MODEL = 'from-env';
  assert.equal((await loadModel()).modelId, 'from-env');
  assert.equal((await loadModel('from-cli')).modelId, 'from-cli');
  for (const provider of ['anthropic', 'openai-compatible']) {
    process.env.PLANNER_PROVIDER = provider;
    assert.equal((await loadModel()).modelId, 'from-env');
  }
  await assert.rejects(loadModel('', 'bad'), /Unknown PLANNER_PROVIDER/);
});

test('missing key fails closed and offline validation works', () => {
  const result = spawnSync(process.execPath, [cli, '--live'], { env, encoding: 'utf8' });
  assert.equal(result.status, 1);
  assert.match(result.stderr, /XAI_API_KEY/);
  assert.equal(spawnSync(process.execPath, [planner, '--validate', '../templates/tasks.json'], { env }).status, 0);
});

test('offline workflow commits two branches, checks merged files and rejects edited evidence', async () => {
  const result = await runStudio(async role => fixtures[role]);
  const report = { mode: 'offline-fixtures', calls: [], ...result };
  assert.equal(new Set(Object.values(report.commits)).size, 3);
  assert.equal(verifyReport(report).length, 4);
  assert.throws(() => verifyReport({ ...report, mode: 'live-xai' }), /metadata/);
  report.cases[0].decision = 'ship';
  assert.throws(() => verifyReport(report));
});

test('incorrect worktree or dependencies stop before implementation', async () => {
  for (const change of [task => task.worktree = 'qa', task => task.depends_on = ['T-003']]) {
    const plan = structuredClone(fixtures.Director);
    change(plan.tasks[0]);
    await assert.rejects(runStudio(async () => plan), /assignment|cycle/);
  }
});

test('a wrong decision stops before QA, a rejected review stops before merge', async () => {
  const wrong = structuredClone(fixtures);
  wrong['Backend Engineer'].failedAndMissing = 'review';
  const calls = [];
  await assert.rejects(runStudio(async role => {
    calls.push(role);
    return wrong[role];
  }), /Wrong decision/);
  assert.ok(!calls.includes('QA Engineer'));
  await assert.rejects(runStudio(async role => role === 'QA Engineer'
    ? { approved: false, summary: 'Please revise' } : fixtures[role]), /QA rejected/);
});

// Intercept the HTTP boundary so these tests exercise the real xAI adapter without a network or key.
test('planner and live command send strict xAI schemas and preserve only response metadata', t => {
  const cwd = mkdtempSync(join(tmpdir(), 'studio-test-'));
  t.after(() => rmSync(cwd, { recursive: true, force: true }));
  const mock = `
    import assert from 'node:assert/strict';
    const fixtures = ${JSON.stringify(fixtures)};
    globalThis.fetch = async (url, options) => {
      assert.equal(String(url), 'https://api.x.ai/v1/chat/completions');
      assert.equal(new Headers(options.headers).get('authorization'), 'Bearer mock-only');
      const body = JSON.parse(options.body);
      assert.equal(body.model, 'grok-4.7');
      assert.equal(body.response_format.type, 'json_schema');
      assert.equal(body.response_format.json_schema.strict, true);
      const fields = body.response_format.json_schema.schema.properties;
      const role = fields.tasks ? 'Director' : fields.complete ? 'Backend Engineer'
        : fields.ship ? 'Frontend Engineer' : 'QA Engineer';
      return Response.json({
        id: 'test-' + role, model: body.model,
        choices: [{index: 0, finish_reason: 'stop', message: {role: 'assistant', content: JSON.stringify(fixtures[role])}}],
        usage: { prompt_tokens: 10, completion_tokens: 20, total_tokens: 30 }
      });
    };`;
  const run = (...args) => {
    const r = spawnSync(process.execPath, ['--import', 'data:text/javascript,' + encodeURIComponent(mock), ...args],
      { cwd, env: { ...env, XAI_API_KEY: 'mock-only' }, encoding: 'utf8' });
    assert.equal(r.status, 0, r.stderr);
    return r.stdout;
  };
  assert.equal(JSON.parse(run(planner, '--prompt', 'Plan a release')).tasks.length, 3);
  const stdout = run(cli, '--live');
  const path = stdout.match(/Saved (reports\/live-xai-\d+\.json)/)[1];
  const raw = readFileSync(join(cwd, path), 'utf8');
  assert.doesNotMatch(raw + stdout, /mock-only/);
  const report = JSON.parse(raw);
  assert.equal(report.mode, 'live-xai');
  assert.deepEqual(new Set(report.calls.map(c => c.role)), new Set(Object.keys(fixtures)));
  assert.ok(report.calls.every(c => c.tokens === 30 && c.id === 'test-' + c.role));
  assert.match(run(cli, '--verify', path), /Verified four saved cases/);
});
