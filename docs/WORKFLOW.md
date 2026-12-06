# WORKFLOW

Recommendations for fast, safe iteration (use judgement and say so when deviating). Put checkable lessons in `app/src/test/lessons.test.ts`; add process lessons — with why — to the relevant workflow doc.

## Fixing

- Write a failing test first, then fix.
- Prove the root cause with the cheapest hack before building the real fix.

## Running tests

- Never run the full suite (`npm test`) locally — CI runs it across Windows, macOS, and Linux.
- Run from `app/` by file path: `npx vitest run <files>` (relative to `app/`: mirrors `src/<path>` → `src/test/src/<path>`, `scripts/<path>` → `src/test/scripts/<path>`). Avoid `vitest related` and `--changed` (`strings.ts` and shared protocols pull in nearly every test).
- After rewording a string in `app/src/lib/shared/strings.ts`, search `app/src/test` for the old text and run those files.
- After changing the test harness or `app/vitest.config.mts`, run one file per affected project; after changing a fixture, run the files using it.
- Non-unit tests are excluded from `test:unit` / `verify:fast` — run affected files manually by path, never a whole project. Program-spawning files are named for the real program they start (enforced by `app/src/test/helpers/programs.ts`; modules tested both with fakes and real programs split into `foo.test.ts` + `foo.<suffix>.test.ts`). Use `-t '<distinctive substring without regex chars>'` while iterating (check it reports 1 passed, not all skipped), then run the whole file once before committing (later tests may depend on earlier ones):
  - `.git` — real `git` CLI (playground `.git` files run in the `playground` project)
  - `.7zip` — bundled 7-Zip CLI (run `npm run build` first)
  - `.shells` — real shells (`node-pty`, login shell env)
  - `.system` — other OS/native binaries (`reg.exe`, `taskkill`, `esbuild`, etc.)
  - `.electron` — Electron app end-to-end tests (run `npm run build` first; see `docs/WORKFLOW-E2E.md`)
  - `.perf` — Electron performance benchmarks (run via `npm run perf`, never `npm run build`; see `docs/WORKFLOW-PERF.md`)
- `src/test/build/` (`packaging` project — bundling, fuses, installer, CLI scripts) is also excluded from `test:unit`; run matching files by path when changing build/packaging config.

## Reviewing

- Before committing or handing a non-trivial change set to the user for review (skip only for trivial, mechanical, or user-dictated edits such as `durations.json`, release bumps, or one-line typos), get an independent sign-off from a fresh-context, read-only reviewer (e.g. a subagent using the parent's model, not a downgraded fast model) once targeted tests pass:
  - Keep the brief neutral — point it at the change set and ask it to check correctness, edge cases, missed call sites or docs, architectural invariants, and test strength (false negatives or brittle assertions) against the codebase.
  - Fix every verified Medium+ finding (Low findings are optional; re-check and explain rather than apply any disputed claim). If Medium+ fixes were made, send the revised change set back to the same reviewer to verify the fixes (cap at 3 rounds; if still disputed, take the safer code-verified call and note the disagreement in your report).

## Committing and pushing

- For UI/visual/rendering changes, inspect the running app across affected states at 100%, 125%, and 150% (pixel-diff against the prior commit where output should match).
- When adding a control or F1 shortcut group, search `app/src/test/e2e` for affected bars, lists, and buttons and run every matching file before pushing.
- Stress list-scrolling or layout changes on CI with `stress.yml` before pushing (see `docs/WORKFLOW-CI.md`).
- Commit from the repo root only after checks, unit tests, and build pass — naming only your files and **never piping** (pipes hide failing exit codes):
  `npm --prefix app run verify:fast && npm --prefix app run build && git add <paths> && git commit -m '<header>' -m '<bullets, one per line>' -- <paths>`
  Omit the second `-m` when there is no body; never pass a third `-m` (adds a blank line the commit-msg hook rejects).
- Commit housekeeping (include in the same commit, and name in subagent briefs):
  - Tests skipped on any OS: update `app/src/test/skipped.json` (CI checks skip counts only after all shards pass).
  - Removed fixed e2e sleeps: lower `fixedSleeps` in `app/src/test/lessons.test.ts`.
  - Files that must stay executable on Windows (e.g. `.githooks/commit-msg`): stage with `git add --chmod=+x <path>` and commit without `-- <paths>` once nothing else is staged (`-- <paths>` reads non-executable mode from the Windows working tree).
- After committing to `main`, run `npm --prefix app run push` in the background (never piped). It pushes without force and watches CI (exiting 1 on push failure or on the first failed job while others still run, and 2 if pushed but unwatched — see `docs/WORKFLOW-CI.md` on failure).
- After adding, splitting, or slowing down e2e files, once `main` CI has passed, run `npm --prefix app run durations` and commit `app/src/test/durations.json`.
