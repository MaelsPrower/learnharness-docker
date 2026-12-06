# LearnHarness Server Edition

Use only the tag and commit in config/upstream.json. Follow upstream AGENTS.md.
The approved architecture is docs/architecture-audit-0.8.0.md.
Maintain ordered patches as the only distribution source of app changes.
Never skip a failed patch, use production profiles as fixtures, contact private
infrastructure from public CI, or publish latest without explicit release approval.
Keep changes in separate reviewable commits and record actual validation results.
