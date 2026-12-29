# grok-agent-studio

A starter kit for coordinating Grok agents in isolated Git worktrees. The [playbook](STUDIO.md) describes how to run a team with Grok Bot or Grok Build. The [runnable example](director-tools/example/) uses the xAI API directly through `@ai-sdk/xai`.

## Try a release review

A required check failed and some evidence is missing. Should a team block the release or send it for review? In this example a Director assigns the work, two specialists implement the decision table and user-facing labels in parallel, and a separate QA request reviews the combined result.

With Git 2.28+ and Node.js 20+, run these commands from the repository root.

```bash
cd director-tools
npm ci --ignore-scripts
npm run demo              # Offline, with handwritten responses
npm test                  # Includes a mocked xAI HTTP exchange
```

For a live run, use an [xAI API key](https://console.x.ai/) with access to [Grok 4.7](https://docs.grok.com/developers/grok-4-7). This Bash command reads it privately for one run. It makes up to four billable requests with retries disabled. The demo always uses xAI. Set `PLANNER_MODEL` to select another Grok model with structured outputs.

```bash
# From director-tools/
bash -c 'read -rsp "xAI API key: " key && echo && XAI_API_KEY="$key" npm run demo:live'
```

The runner validates the [plan](director-tools/plan-tasks.mjs), writes only JSON to two temporary worktrees, checks all four cases, and merges locally after QA approval. It checks the merged files again and removes the temporary repository. Model output never runs as code. The example uses its own checks and does not require the full team's Taskfile or performance workflow.

| Required checks | Evidence | Expected decision |
| --- | --- | --- |
| Failed | Missing | Block |
| Failed | Complete | Block |
| Passed | Missing | Review |
| Passed | Complete | Ship |

### Inspect a run

Each successful run prints the path to a JSON report in `director-tools/reports/`. The report contains the completed plan, both files, the four results, the QA verdict and temporary commit IDs. Live reports also include the role, model, response ID and token usage for each request. Offline reports use `offline-fixtures` and an empty call list.

```bash
# Substitute the path printed by the runner
npm run demo:verify -- reports/live-xai-1234567890123.json
```

Verification checks the saved data for consistency. It cannot authenticate the origin of a report. Reports are ignored by Git. Review the generated text and request metadata before sharing one. A failed gate exits without publishing or merging anything into your checkout.

## Configure the Director

The planner now defaults to **xAI**. If you previously relied on the implicit Anthropic default, set `PLANNER_PROVIDER=anthropic` before generating a plan. The selected provider receives your prompt and any supplied spec. Validation with `--validate` stays offline.

| `PLANNER_PROVIDER` | Credential | Default model |
| --- | --- | --- |
| `xai` | `XAI_API_KEY` | `grok-4.7` |
| `anthropic` | `ANTHROPIC_API_KEY` | `claude-opus-4-5` |
| `openai-compatible` | `OPENAI_API_KEY` and optional `OPENAI_BASE_URL` | Supply a model explicitly |

Use `PLANNER_MODEL` to override a default or `--model` to override both. A missing xAI key stops generation without contacting an alternate provider.

## Full studio workflow

```mermaid
flowchart LR
    O[Owner request] --> D[Director bot]
    D -->|plan-tasks.mjs<br/>Zod-validated| T[(tasks.json)]
    T --> S1[Specialist bot A<br/>worktrees/backend]
    T --> S2[Specialist bot B<br/>worktrees/frontend]
    T --> S3[Specialist bot C<br/>worktrees/integrations]
    S1 --> V{task verify<br/>typecheck · lint · build · test}
    S2 --> V
    S3 --> V
    V -->|fail: back to owner bot| T
    V -->|pass| R[QA + Performance review<br/>artifacts/qa · artifacts/perf]
    R -->|changes requested| T
    R -->|sign-off| M[Director merges to main<br/>records proof in tasks.json]
```

## Why this prevents agent drift

- **One plan, one source of truth.** `tasks.json` is generated against a Zod schema, so every task has an ID, a single owner, a worktree, dependencies, a verify command and acceptance criteria. Bots work from the plan, not from memory of a chat.
- **Isolated worktrees.** Each specialist edits only its own Git worktree and branch. Parallel agents cannot overwrite each other's files.
- **A mechanical gate.** `task verify` runs typecheck, lint, build and tests the same way every time. A branch that fails never reaches review.
- **Independent review.** QA and Performance bots check the result against acceptance criteria and leave evidence in `artifacts/`. The bot that wrote the code does not grade it.
- **Proof before "done".** A task is `done` only when its `proof` field records the passing verify output and review sign-off. The Director is the only bot that merges.
- **Human control.** Pushing to a remote, deploying, publishing or spending money needs the owner's explicit approval.

## Set up a full studio project

Requirements: Git, Node.js 20+, [go-task](https://taskfile.dev) 3.x, and Grok Bot / Grok Build (or any agent runner that can read Markdown instructions).

```bash
git clone https://github.com/OleksiiKuzminov/grok-agent-studio.git
cd grok-agent-studio

# 1. Start a project from the templates
mkdir -p projects/my-app && cd projects/my-app
cp ../../templates/Taskfile.yml ../../templates/tasks.json .
echo "Create a release checklist with clear pass and fail states." > SPEC.md
git init -b main repo && cd repo && git commit --allow-empty -m "Initial commit" && cd ..
git -C repo worktree add ../worktrees/backend -b feat/backend
git -C repo worktree add ../worktrees/frontend -b feat/frontend
git -C repo worktree add ../worktrees/integrations -b feat/integrations
mkdir -p artifacts/qa artifacts/perf

# 2. Let the Director draft a plan (optional; needs a model API key in the environment)
cd ../../director-tools && npm ci --ignore-scripts
# Skip the next command for an offline setup. For Grok, export XAI_API_KEY first.
node plan-tasks.mjs --project my-app --spec ../projects/my-app/SPEC.md \
  --prompt "Plan milestone M1" --out ../projects/my-app/tasks.json

# 3. Validate any plan offline, without a model call
node plan-tasks.mjs --validate ../projects/my-app/tasks.json

# 4. Run the verify gate inside a worktree before asking for review
cd ../projects/my-app/worktrees/backend && task -t ../../Taskfile.yml verify
```

Then give the Director and each specialist bot the playbook in [`STUDIO.md`](STUDIO.md) as their operating instructions, and adjust the role names to your team.

## Folder layout

```
grok-agent-studio/
  README.md
  STUDIO.md                  # Operating playbook: roster, layout, rules, handoffs
  templates/
    Taskfile.yml             # Verify gate copied into each project
    tasks.json               # Starter plan copied into each project
  director-tools/
    plan-tasks.mjs           # Generates and validates tasks.json (Vercel AI SDK + Zod)
    example/                 # Release readiness demo, spec and offline inputs
    package.json
  LICENSE
```

A project created from the templates looks like this:

```
projects/<slug>/
  SPEC.md                    # Product/technical spec, owned by the Director
  tasks.json                 # Shared task state
  Taskfile.yml               # Quality gate
  repo/                      # Main Git repository (main branch)
  worktrees/
    backend/                 # feat/backend
    frontend/                # feat/frontend
    integrations/            # feat/integrations
  artifacts/
    qa/                      # Test reports, screenshots, repro steps
    perf/                    # Benchmarks and profiling reports
```

## tasks.json

Each task records:

| Field | Meaning |
| --- | --- |
| `id` | Stable ID such as `T-001` |
| `title` | Concrete, checkable piece of work |
| `owner` | Exactly one bot from the roster |
| `worktree` | Where the owner works (`repo`, `worktrees/<role>`, `qa`, `perf`) |
| `model_tier` | `strong`, `standard` or `none`, a hint for how much model power the task needs |
| `status` | `todo`, `in_progress`, `blocked` or `done` |
| `depends_on` | Task IDs that must be `done` first |
| `verify_cmd` | Command that proves the task, usually `task verify` |
| `acceptance_criteria` | What QA checks |
| `proof` | Evidence recorded when the task is done |

## Customizing roles

The default roster is Director, Backend Engineer, Frontend Engineer, Integration Engineer, QA Engineer and Performance Engineer. To use different roles, change the `owner` and `worktree` enums in [`director-tools/plan-tasks.mjs`](director-tools/plan-tasks.mjs), the roster table in [`STUDIO.md`](STUDIO.md), and the example in [`templates/tasks.json`](templates/tasks.json).

## License

[Apache-2.0](LICENSE)
