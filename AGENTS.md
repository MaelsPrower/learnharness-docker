# LearnHarness Server Edition

Use only the tag and commit in config/upstream.json. Follow upstream AGENTS.md.
The approved architecture is docs/architecture-audit-0.8.0.md.
Maintain ordered patches as the only distribution source of app changes.
Never skip a failed patch, use production profiles as fixtures, contact private
infrastructure from public CI, or publish latest without explicit release approval.
Keep changes in separate reviewable commits and record actual validation results.

For a fresh local or cloud checkout, read docs/cloud-development.md and
docs/validation.md before continuing. Generated app sources live under .build;
app changes must be exported as ordered patches, never committed as a copied app.

For Compose deployments delivered to the user, target Dockhand. Deliver one
self-contained Compose YAML with editable values under `services.*.environment`.
Use placeholders for secrets. Do not require a separate `.env`, `env_file`,
companion configuration files, or host environment variables.
