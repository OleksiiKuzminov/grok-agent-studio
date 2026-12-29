# Release readiness

Build a release status indicator for a team that checks product standards.
When a required check fails, block release even if some evidence is missing.
Otherwise send incomplete evidence to review. Only complete, passing releases can ship.

The backend maps each case to one decision in decisions.json.
The keys are failedAndMissing, failedOnly, missingOnly and complete.
Use block, review or ship as the values.

The frontend maps those three decision codes to concise, distinct English labels
in labels.json. Each label must begin with the corresponding verb (Block, Review
or Ship), contain at most 40 characters and make sense to a release manager.

QA checks all four cases, the precedence rule and the clarity of each rendered label.
