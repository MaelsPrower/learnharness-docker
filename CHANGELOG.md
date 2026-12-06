# Changelog

## 0.8.0-rcs-dev — unreleased

- Pin upstream v0.8.0 to commit 0aecb368fd47d4ad679949664c581cff74f9cce2.
- Fail on missing/conflicting/unlisted patches; never reuse an existing source directory.
- Separate CI, candidate publication, upstream reporting and explicitly approved stable promotion.
- Package the upstream curated standalone server and run as node with a bounded liveness check.
- Add keyless SearXNG, bounded response parsing and request cancellation.
- Add managed bootstrap with upstream endpoint-bound credentials, strict env validation,
  idempotence, protected infrastructure settings and restricted learner file roots.
- Make Vision optional; exclude unavailable visual tools and reject unsupported image payloads.
- Add Russian learning-language default and per-profile selection without rewriting prompt overrides.
- Disable generated demos and Jina fallback in Managed Mode pending the relevant execution gates.
- Update vulnerable runtime dependencies within declared upstream version ranges.
- Add synthetic standalone/browser proof for bootstrap, native tool calls, saved answer and restart.

This is a development candidate. See docs/validation.md for actual gates and limitations.
