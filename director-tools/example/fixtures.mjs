// Handwritten inputs for exercising the workflow without network access.
function task(id, owner, worktree, title, depends_on = []) {
  return {
    id, owner, worktree, title, depends_on, model_tier: 'standard', status: 'todo',
    verify_cmd: 'task verify', acceptance_criteria: [title], proof: '',
  };
}

export const fixtures = {
  Director: {
    project: 'release-readiness', spec: 'SPEC.md', milestone: 'M1', updated_at: '',
    tasks: [
      task('T-001', 'Backend Engineer', 'worktrees/backend', 'Map all cases with failure taking precedence'),
      task('T-002', 'Frontend Engineer', 'worktrees/frontend', 'Label each decision with a short verb phrase'),
      task('T-003', 'QA Engineer', 'qa', 'Verify the four rendered decisions', ['T-001', 'T-002']),
    ],
  },
  'Backend Engineer': {
    failedAndMissing: 'block', failedOnly: 'block', missingOnly: 'review', complete: 'ship',
  },
  'Frontend Engineer': { block: 'Block release', review: 'Review evidence', ship: 'Ship release' },
  'QA Engineer': { approved: true, summary: 'Failures take precedence. All four cases have clear labels.' },
};
