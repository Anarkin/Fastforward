# AGENTS

## Mandatory TDD for fixes

- Write a failing test first, then make it pass.
- Prove the root cause with the cheapest hack before building the real fix.

## Mandatory code reviews

- Before committing or handing off a non-trivial change set (skip trivial or mechanical edits), get sign-off from a fresh-context, read-only subagent on the parent's model and effort once targeted tests pass.
- Give a neutral brief: check correctness, edge cases, invariants, docs, and test strength against the codebase.
- Fix all verified Medium+ findings (Low optional) and re-verify with the same reviewer (max 5 rounds; if still disputed, take the safer call and note it).

## Protected files

Do not change the following files without approval. If you think an update is necessary or would be beneficial, suggest it and wait for approval.

- [AGENTS.md](AGENTS.md)
- [CODEOWNERS](CODEOWNERS)
- [LICENSE](LICENSE)
- [docs/README.md](docs/README.md)
- [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)

## Documentation - Must reads

Always read these files before starting, no matter what.

- [docs/README.md](docs/README.md)
- [docs/CONTRIBUTING.md](docs/CONTRIBUTING.md)
- [docs/ARCHITECTURE.md](docs/ARCHITECTURE.md)
- [docs/WORKFLOW.md](docs/WORKFLOW.md)

## Documentation - Situational reads

### Workflows

Read the relevant playbook when doing that kind of work.

| File | When to read |
| --- | --- |
| [docs/WORKFLOW-E2E.md](docs/WORKFLOW-E2E.md) | Writing, editing, or debugging `*.electron.test.ts` tests or `app/src/test/e2e/` helpers |
| [docs/WORKFLOW-CI.md](docs/WORKFLOW-CI.md) | Debugging CI failures, flaky tests, or `stress.yml` runs |
| [docs/WORKFLOW-PERF.md](docs/WORKFLOW-PERF.md) | Measuring or optimizing performance, or running/writing `*.perf.test.ts` benchmarks (`npm run perf`) |

### Features

Feature lists with implementation states. Read the relevant file(s) below before changing, reviewing, or documenting behavior in that area. Always read [docs/FEATURES.md](docs/FEATURES.md) first for the legend and table rules before reading or editing any `FEATURES-*.md` file.

| File | When to read |
| --- | --- |
| [docs/FEATURES-APP.md](docs/FEATURES-APP.md) | App-wide features shared by all tools (tabs, windows, keyboard, menus, lists, themes, settings, updates) |
| [docs/FEATURES-TEXT.md](docs/FEATURES-TEXT.md) | Shared text-engine features (drawing, whitespace, scrolling, selection, find — viewer, editor, diff, and Markdown code blocks) |
| [docs/FEATURES-CANVAS.md](docs/FEATURES-CANVAS.md) | Canvas tool |
| [docs/FEATURES-COMMANDER.md](docs/FEATURES-COMMANDER.md) | Commander (file manager) tool |
| [docs/FEATURES-DIFF.md](docs/FEATURES-DIFF.md) | Diff tool and diff views in Git |
| [docs/FEATURES-EDITOR.md](docs/FEATURES-EDITOR.md) | Editor tool |
| [docs/FEATURES-GIT.md](docs/FEATURES-GIT.md) | Git tool |
| [docs/FEATURES-TERMINAL.md](docs/FEATURES-TERMINAL.md) | Terminal tool |
| [docs/FEATURES-VIEWER.md](docs/FEATURES-VIEWER.md) | Viewer tool (text, hex, images, Markdown, PDF) |
