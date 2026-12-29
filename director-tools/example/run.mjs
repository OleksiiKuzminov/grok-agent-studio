import { mkdirSync, readFileSync, writeFileSync } from 'node:fs';
import { loadModel } from '../plan-tasks.mjs';
import { runStudio, verifyReport } from './studio.mjs';

async function main(mode, file) {
  if (mode === '--verify') {
    if (!file) throw new Error('Pass the report path after --verify');
    const report = JSON.parse(readFileSync(file, 'utf8'));
    console.table(verifyReport(report));
    console.log('Verified four saved cases and QA approval. Mode: ' + report.mode);
    return;
  }
  if (!['--live', '--offline'].includes(mode) || file) {
    throw new Error('Choose --offline, --live or --verify <report.json>');
  }
  const live = mode === '--live';
  const calls = [];
  let ask;
  if (live) {
    const model = await loadModel(undefined, 'xai');
    const { generateObject } = await import('ai');
    console.log('Live xAI run using ' + model.modelId + ' (up to 4 API calls)');
    ask = async (role, schema, system, prompt) => {
      console.log('Requesting ' + role);
      const { object, usage, response } = await generateObject({
        model, schema, system, prompt, maxRetries: 0, maxOutputTokens: 4096,
        abortSignal: AbortSignal.timeout(120_000),
      });
      calls.push({ role, model: response.modelId, id: response.id, tokens: usage.totalTokens });
      return object;
    };
  } else {
    console.log('Offline example using handwritten fixtures. No API calls.');
    const { fixtures } = await import('./fixtures.mjs');
    ask = async role => fixtures[role];
  }

  const result = await runStudio(ask);
  const report = { mode: live ? 'live-xai' : 'offline-fixtures', calls, ...result };
  const path = 'reports/' + report.mode + '-' + Date.now() + '.json';
  for (const task of report.plan.tasks) task.verify_cmd = 'npm run demo:verify -- ' + path;
  console.table(verifyReport(report));
  mkdirSync('reports', { recursive: true });
  writeFileSync(path, JSON.stringify(report, null, 2) + '\n', { flag: 'wx', mode: 0o600 });
  console.log('QA approved. Both branches merged and verified in a temporary local repo.');
  console.log('Saved ' + path);
}

main(...process.argv.slice(2)).catch(error => {
  // Avoid printing provider payloads, headers or input data on failure.
  const key = process.env.XAI_API_KEY?.trim();
  const message = error.statusCode ? 'Provider returned HTTP ' + error.statusCode : error.message;
  console.error('Demo failed: ' + (key ? message.replaceAll(key, '[redacted]') : message));
  process.exitCode = 1;
});
