# WORKFLOW

Recommendations for fast, safe iteration (use judgement and say so when deviating). Put enforceable checks in `app/src/test/lessons.test.ts`; record process lessons here.

## Testing

- Never run the full suite (`npm test`) locally — CI runs it across Windows, macOS, and Linux.
- Run targeted tests from `app/` by path: `npx vitest run <files>` (`src/<p>` → `src/test/src/<p>`, `scripts/<p>` → `src/test/scripts/<p>`). Avoid `vitest related` and `--changed` (`strings.ts` and shared protocols pull in almost everything).
- After rewording `app/src/lib/shared/strings.ts`, search `app/src/test` for the old text and run matching files. After harness or `vitest.config.mts` changes, run one file per affected project.
- Non-unit tests are excluded from `test:unit` / `verify:fast` — run affected files by path (iterate with `-t '<substring>'`, then run the whole file before committing). Program-spawning files use suffix projects (`app/src/test/helpers/programs.ts`):
  - `.git` — real `git` CLI (playground `.git` runs in `playground`)
  - `.7zip` — bundled 7-Zip CLI (build first)
  - `.exiftool` — bundled ExifTool CLI (build first)
  - `.shells` — real shells (`node-pty`, login shell env)
  - `.system` — other OS binaries (`reg.exe`, `taskkill`, `esbuild`, etc.)
  - `.electron` — Electron e2e tests (build first)
  - `.perf` — Electron perf benchmarks (`npm run perf`, never `npm run build`)
  - `src/test/build/` — `packaging` project (bundling, fuses, installer, CLI scripts)

## Committing and pushing

- Before pushing: verify visual changes at 100%, 125%, and 150%; for new controls or F1 groups, run all matching `app/src/test/e2e` files; for list-scrolling or layout changes, stress them on CI with `stress.yml`.
- Commit from the repo root only after checks, unit tests, and build pass (never piped, naming only your files):
  `npm --prefix app run verify:fast && npm --prefix app run build && git add <paths> && git commit -m '<header>' -m '<bullets, one per line>' -- <paths>`
  Omit the second `-m` if there is no body; never pass a third `-m`.
- Same-commit housekeeping:
  - OS-skipped tests: update `app/src/test/skipped.json`.
  - Removed e2e sleeps: lower `fixedSleeps` in `app/src/test/lessons.test.ts`.
  - Executable files on Windows (e.g. `.githooks/commit-msg`): `git add --chmod=+x <path>`, then commit without `-- <paths>` once nothing else is staged.
- Push to `main` via `npm --prefix app run push` in the background (never piped); it pushes and watches CI.
- After adding, splitting, or slowing e2e files and green `main` CI, run `npm --prefix app run durations` and commit `app/src/test/durations.json`.

## End-to-end tests

- Waiting (`app/src/test/e2e/waits.ts`, `scrollingPlaces.ts`): use `untilSettled` or `untilDrawnSettled` (with `onceDrawn` — macOS stalls pause scroll listeners ~1 s), `recordPainted` + `onceTwoFramesDrawn` for gliding scrolls, a fresh paint stamp before `capturePage` (`cursorAppFixtures.ts`), and an Electron `-r` hook for startup (`openingWatch.ts`).
- Scales and viewports: CI runs Windows at 125% (others 100%) and nightly `scales.yml` runs 100%/150%/175% on 1920×1080 (~1097×589 CSS px at 175%). Compare geometry within a fraction of a pixel, keep pointer targets inside the smallest viewport, scroll GPU lists before clicking, and wait for wider/narrower rather than exact window widths.
- Isolation and files: reset shared-app state in `beforeEach`, restore the active view and release held buttons in `finally`, write watched files with `writeWhole` or `writeOver` (`app/src/test/helpers/fixtures.ts`) rather than truncating writes, and wait for the final directory state after Commander file ops (links before unlinks, `.part` copies).

## CI failures and flakes

- Inspect every failed job once the run finishes — don't just rerun (most flakes are real bugs). Add persistent diagnostics rather than throwaway stress logs.
- Logs and hangs: `Shell` (`app/src/shell/main/shell.ts`) drops consecutive identical page logs; e2e timeouts print hang reports (`app/src/test/e2e/electronSetup.ts`) with Windows `cdb` stacks (resolve `electron` frames via `lm m electron` offset + `electron.exe.sym`).
- Reproduce flakes before fixing (root-cause them, never retries/skips/inflated timeouts):
  - Unit: `npx vitest run <file> -t '<name>' --repeats 20` (order-dependent: `--project unit --maxWorkers=1 --sequence.seed=<seed>`).
  - Local e2e: loop the single file (local runs prove mechanisms, not that a CI flake is gone).
  - CI / other OS: push a temporary branch (delete after) and run `.github/workflows/stress.yml`:
    `gh workflow run stress.yml --ref <branch> -f os=<ubuntu-latest|macos-latest|windows-latest> -f files="<paths-from-app>" -f times=<count> [-f scale=1.25] [-f jobs=<count>] [-f every=true]`
    Use `-f scale=1.25` for Windows CI; stress the file alone before its shard; prefer Linux/Windows over macOS (5-job cap); size runs with `ln(0.05) / ln(1 - rate)` for 95% confidence.
- Watch manual runs with `gh run watch <run> --interval 60` (avoid the 3 s default exhausting GitHub's API limit).

## Performance

- Run from `app/`: `npm run perf -- --runs=<count> --against=<commit> <files> -t '<substring>'` on an idle machine (CLI flags in `app/scripts/perfRuns.mts`; `FASTFORWARD_PERF_*` switches in `app/src/test/perf/`).
- For text rendering, also run `src/test/perf/heavy.perf.test.ts` (worst-case files from `app/scripts/playground/heavyFiles.mts`, including `nemesis.js`); benchmark any file with `FASTFORWARD_PERF_FILE=<path>` and `src/test/perf/file.perf.test.ts`.
- Start from `Main work a step ms` (includes between-frame work that `Frame work` misses) and verify the scenario actually moved what it measures.
