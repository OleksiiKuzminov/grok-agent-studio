# grok-agent-studio

**A small, open-source starter kit for running a multi-agent software studio on Grok Bot / Grok Build.** One Director bot plans the work as a schema-validated `tasks.json`, specialist bots build in isolated Git worktrees, and nothing reaches `main` until it passes a `go-task` verify gate and independent QA and performance review.

## How it works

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

## Quickstart

Requirements: Git, Node.js 20+, [go-task](https://taskfile.dev) 3.x, and Grok Bot / Grok Build (or any agent runner that can read Markdown instructions).

```bash
git clone https://github.com/OleksiiKuzminov/grok-agent-studio.git
cd grok-agent-studio

# 1. Start a project from the templates
mkdir -p projects/my-app && cd projects/my-app
cp ../../templates/Taskfile.yml ../../templates/tasks.json .
git init repo && cd repo && git commit --allow-empty -m "Initial commit" && cd ..
git -C repo worktree add ../worktrees/backend -b feat/backend
git -C repo worktree add ../worktrees/frontend -b feat/frontend
git -C repo worktree add ../worktrees/integrations -b feat/integrations
mkdir -p artifacts/qa artifacts/perf

# 2. Let the Director draft a plan (optional; needs a model API key in the environment)
cd ../../director-tools && npm install
node plan-tasks.mjs --project my-app --spec ../projects/my-app/SPEC.md \
  --prompt "Plan milestone M1" --out ../projects/my-app/tasks.json

# 3. Validate any plan offline, without a model call
node plan-tasks.mjs --validate ../projects/my-app/tasks.json

# 4. Run the verify gate inside a worktree before asking for review
cd ../projects/my-app/worktrees/backend && task verify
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
