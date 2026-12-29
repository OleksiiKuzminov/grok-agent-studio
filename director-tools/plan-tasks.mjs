#!/usr/bin/env node
// Director planner: generate a Zod-validated tasks.json, or validate an existing one offline.
import fs from 'node:fs';
import { fileURLToPath } from 'node:url';
import { z } from 'zod';

export const OWNERS = [
  'Director',
  'Backend Engineer',
  'Frontend Engineer',
  'Integration Engineer',
  'QA Engineer',
  'Performance Engineer',
];

export const WORKTREES = [
  'repo',
  'worktrees/backend',
  'worktrees/frontend',
  'worktrees/integrations',
  'qa',
  'perf',
];

export const TaskSchema = z.object({
  id: z.string().regex(/^T-\d{3,}$/).describe('Short ID like T-001, T-002'),
  title: z.string().min(1).describe('Concise, concrete task title'),
  owner: z.enum(OWNERS),
  worktree: z.enum(WORKTREES),
  model_tier: z.enum(['strong', 'standard', 'none']),
  status: z.enum(['todo', 'in_progress', 'blocked', 'done']),
  depends_on: z.array(z.string()),
  verify_cmd: z.string().min(1),
  acceptance_criteria: z.array(z.string().min(1)).min(1),
  proof: z.string(),
});

export const PlanSchema = z.object({
  project: z.string().min(1),
  spec: z.string().min(1),
  updated_at: z.string(),
  milestone: z.string().min(1),
  tasks: z.array(TaskSchema).min(1),
});

/** Returns a list of integrity problems beyond the schema (empty when the plan is consistent). */
export function checkIntegrity(plan) {
  const problems = [];
  const ids = new Set();
  for (const t of plan.tasks) {
    if (ids.has(t.id)) problems.push(`Duplicate task id ${t.id}`);
    ids.add(t.id);
  }
  for (const t of plan.tasks) {
    for (const dep of t.depends_on) {
      if (dep === t.id) problems.push(`${t.id} depends on itself`);
      else if (!ids.has(dep)) problems.push(`${t.id} depends on unknown task ${dep}`);
    }
    if (t.status === 'done' && !t.proof.trim()) problems.push(`${t.id} is done but has no proof`);
  }
  // Cycle detection (DFS with colors).
  const byId = new Map(plan.tasks.map((t) => [t.id, t]));
  const state = new Map();
  const visit = (id, path) => {
    if (state.get(id) === 'done') return;
    if (state.get(id) === 'visiting') {
      problems.push(`Dependency cycle: ${[...path, id].join(' -> ')}`);
      return;
    }
    state.set(id, 'visiting');
    for (const dep of byId.get(id)?.depends_on ?? []) if (byId.has(dep)) visit(dep, [...path, id]);
    state.set(id, 'done');
  };
  for (const id of byId.keys()) visit(id, []);
  return problems;
}

export function validatePlan(data) {
  const parsed = PlanSchema.safeParse(data);
  if (!parsed.success) {
    return { ok: false, problems: parsed.error.issues.map((i) => `${i.path.join('.') || '(root)'}: ${i.message}`) };
  }
  const problems = checkIntegrity(parsed.data);
  return { ok: problems.length === 0, problems, plan: parsed.data };
}

const USAGE = `Usage:
  node plan-tasks.mjs --validate <tasks.json>
  node plan-tasks.mjs --project <slug> (--prompt "<request>" | --spec <SPEC.md>) [--milestone M1] [--model <model-id>] [--out <tasks.json>]

Environment for generation:
  PLANNER_PROVIDER   xai (default), anthropic or openai-compatible
  PLANNER_MODEL      overrides grok-4.7 (xai) or claude-opus-4-5 (anthropic), --model takes priority
  XAI_API_KEY        required for xai
  ANTHROPIC_API_KEY  required when PLANNER_PROVIDER=anthropic
  OPENAI_API_KEY     required when PLANNER_PROVIDER=openai-compatible
  OPENAI_BASE_URL    optional base URL for an OpenAI-compatible endpoint`;

function parseArgs(argv) {
  const flags = {};
  for (let i = 0; i < argv.length; i++) {
    const a = argv[i];
    if (!a.startsWith('--')) continue;
    const key = a.slice(2);
    const next = argv[i + 1];
    if (next !== undefined && !next.startsWith('--')) {
      flags[key] = next;
      i++;
    } else {
      flags[key] = true;
    }
  }
  return flags;
}

function validateFile(file) {
  let data;
  try {
    data = JSON.parse(fs.readFileSync(file, 'utf8'));
  } catch (err) {
    console.error(`${file}: cannot read or parse JSON (${err.message})`);
    return false;
  }
  const result = validatePlan(data);
  if (!result.ok) {
    console.error(`${file}: invalid plan`);
    for (const p of result.problems) console.error(`  - ${p}`);
    return false;
  }
  console.log(`${file}: valid plan (${result.plan.tasks.length} tasks, milestone ${result.plan.milestone})`);
  return true;
}

export async function loadModel(modelId, provider = process.env.PLANNER_PROVIDER || 'xai') {
  if (provider === 'xai') {
    const apiKey = process.env.XAI_API_KEY?.trim();
    if (!apiKey) throw new Error('Set XAI_API_KEY to use Grok. Offline validation needs no key.');
    const { createXai } = await import('@ai-sdk/xai');
    return createXai({ apiKey }).chat(modelId || process.env.PLANNER_MODEL || 'grok-4.7');
  }
  if (provider === 'anthropic') {
    const { createAnthropic } = await import('@ai-sdk/anthropic');
    return createAnthropic()(modelId || process.env.PLANNER_MODEL || 'claude-opus-4-5');
  }
  if (provider === 'openai-compatible') {
    const { createOpenAICompatible } = await import('@ai-sdk/openai-compatible');
    const model = modelId || process.env.PLANNER_MODEL;
    if (!model) throw new Error('Set --model or PLANNER_MODEL for the openai-compatible provider.');
    return createOpenAICompatible({
      name: 'planner',
      baseURL: process.env.OPENAI_BASE_URL || 'https://api.openai.com/v1',
      apiKey: process.env.OPENAI_API_KEY,
    })(model);
  }
  throw new Error(`Unknown PLANNER_PROVIDER "${provider}". Use xai, anthropic or openai-compatible.`);
}

export const directorSystem = `You are the Director of a multi-agent software studio (Director, Backend Engineer, Frontend Engineer, Integration Engineer, QA Engineer, Performance Engineer).
Break the request into an accurate, dependency-ordered tasks.json plan where implementation specialists work in isolated Git worktrees:
- Backend Engineer -> worktrees/backend
- Frontend Engineer -> worktrees/frontend
- Integration Engineer -> worktrees/integrations
- QA Engineer -> qa
- Performance Engineer -> perf
- Director -> repo
Give each task exactly one owner, a verify_cmd (normally "task verify"), and concrete acceptance_criteria.
End each milestone with QA Engineer review tasks, and Performance Engineer tasks when performance matters.
Set model_tier to "strong" for architecture, complex logic, security-sensitive code or hard debugging, "standard" for routine features, tests and scripts, or "none" for pure coordination and merges.
Set initial status to "todo" and proof to "". Use task ids T-001, T-002, and so on. depends_on may only reference ids in the plan.`;

async function generate(flags) {
  const prompt = typeof flags.prompt === 'string' ? flags.prompt : '';
  const specPath = typeof flags.spec === 'string' ? flags.spec : '';
  const project = typeof flags.project === 'string' ? flags.project : 'project';
  const milestone = typeof flags.milestone === 'string' ? flags.milestone : 'M1';
  const outPath = typeof flags.out === 'string' ? flags.out : '';
  const modelId = typeof flags.model === 'string' ? flags.model : '';

  if (!prompt && !specPath) {
    console.error(USAGE);
    process.exit(1);
  }
  if (specPath && !fs.existsSync(specPath)) {
    console.error(`Spec file not found: ${specPath}`);
    process.exit(1);
  }
  const specText = specPath ? fs.readFileSync(specPath, 'utf8') : '';

  const { generateObject } = await import('ai');
  const model = await loadModel(modelId);

  const fullPrompt = [
    `Project slug: ${project}`,
    `Milestone: ${milestone}`,
    `Spec path: ${specPath || 'SPEC.md'}`,
    specText ? `\n--- SPEC (${specPath}) ---\n${specText}\n--- END SPEC ---\n` : '',
    prompt ? `Request:\n${prompt}` : 'Generate the milestone task breakdown from the spec above.',
  ].filter(Boolean).join('\n');

  const { object, usage } = await generateObject({ model, schema: PlanSchema, system: directorSystem, prompt: fullPrompt });

  const plan = {
    ...object,
    project,
    spec: specPath ? specPath.split(/[\\/]/).pop() : object.spec || 'SPEC.md',
    milestone: object.milestone || milestone,
    updated_at: new Date().toISOString(),
  };
  const result = validatePlan(plan);
  if (!result.ok) {
    console.error('Generated plan failed validation:');
    for (const p of result.problems) console.error(`  - ${p}`);
    process.exit(2);
  }

  const json = JSON.stringify(result.plan, null, 2) + '\n';
  if (outPath) {
    fs.writeFileSync(outPath, json, 'utf8');
    console.error(`Wrote ${plan.tasks.length} tasks to ${outPath} (tokens: ${usage?.totalTokens ?? 'n/a'})`);
  } else {
    process.stdout.write(json);
    console.error(`Generated ${plan.tasks.length} tasks (tokens: ${usage?.totalTokens ?? 'n/a'})`);
  }
}

const isMain = process.argv[1] && fs.realpathSync(process.argv[1]) === fs.realpathSync(fileURLToPath(import.meta.url));
if (isMain) {
  const flags = parseArgs(process.argv.slice(2));
  if (flags.help || flags.h) {
    console.log(USAGE);
  } else if (flags.validate) {
    if (typeof flags.validate !== 'string') {
      console.error(USAGE);
      process.exit(1);
    }
    process.exit(validateFile(flags.validate) ? 0 : 1);
  } else {
    generate(flags).catch((err) => {
      console.error(`Planner failed: ${err.message}`);
      process.exit(1);
    });
  }
}
