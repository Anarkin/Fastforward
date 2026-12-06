# WORKFLOW-CI

Guidelines for diagnosing CI failures and reproducing or proving fixes for flaky tests.

## When CI fails

- Inspect every failure — whether or not it looks related to your commit — and every failed job once the run finishes, not just the first job `push` prints. Only rerun a job when GitHub failed to assign a runner or failed an action itself; most failures assumed flaky were real app bugs.
- Read the failed job log, run the failing test locally by path, and fix it in a new commit (for macOS/Linux-only failures on Windows, diagnose from the log).
- Read CI logs before launching stress runs. If logs lack the signal needed to find the cause, add persistent diagnostics to the app or tests (not throwaway stress-branch logs) so future CI failures explain themselves (e.g. quit watch logs held resources every 2 s; waits log what they read).
- On e2e timeouts, read the hang report printed by `app/src/test/e2e/electronSetup.ts` (last steps, window/CPU/DevTools pause state, Windows `cdb` native stacks). `electron` frames in `cdb` only name the nearest export — subtract `electron`'s module base (from `lm m electron`) from the return address and match against the hex start+size `FUNC` lines of `electron.exe.sym` from that Electron release's `electron-v<version>-win32-x64-symbols.zip`.
- Check the logger before treating a missing log line as a skipped step: `Shell` in `app/src/shell/main/shell.ts` drops any page log message identical to the previous page message (even across reloads or intervening main-process logs, so a reload with identical layout logs nothing).
- Use local e2e runs to reproduce a mechanism (CPU throttling, forced stalls, CI window size), never to conclude a CI failure is gone — local speeds and screen sizes differ from CI runners.

## Flaky tests and stress runs

- Fix flakes at their root cause in the app or test — never with retries, skips, or inflated timeouts.
- Bound timeouts separately for the app's own work vs. external Chromium/OS teardown (as `app/src/test/e2e/appLaunch.ts` does: 10 s for app quit, 30 s more for process exit).
- Reproduce before fixing:
  - Unit tests: `npx vitest run <file> -t '<name>' --repeats 20` (from `app/`). For order-dependent failures across shared workers, reproduce with `npx vitest run --project unit --maxWorkers=1 --sequence.seed=<seed> <files>`.
  - Local e2e: loop the single file directly (each file starts the app once, so `--repeats` isn't equivalent), never the whole project or CI run.
  - CI-only or other-OS flakes: push a temporary branch (delete afterward) and dispatch `.github/workflows/stress.yml`:
    `gh workflow run stress.yml --ref <branch> -f os=<ubuntu-latest|macos-latest|windows-latest> -f files="<paths-from-app>" -f times=<count> [-f scale=1.25] [-f jobs=<count>] [-f every=true]`
    Pass `-f scale=1.25` when reproducing Windows CI flakes (`stress.yml` defaults `scale` to `""`); pass `-f every=true` to run every iteration and measure failure rate instead of stopping on the first failure.
- Prefer `ubuntu-latest` or `windows-latest` over `macos-latest` when the flake reproduces there (macOS runners queue slowly and share a 5-job account cap — avoid pushing to `main` while 5 macOS stress jobs hold the runners).
- Stress the failing file alone first; only if that passes cleanly, stress every file of its CI shard (space-separated in `files`; some flakes only trigger after earlier shard tests).
- Size runs to the failure rate with `ln(0.05) / ln(1 - rate)` for 95% confidence (~4 runs for 60%, 20 for 14%, 60 for 5%, 180 for 1/60) — measure the rate before fixing and prove the fix after. Below a few percent, diagnose via logs or deterministic reproduction instead of more runs.
- Watch manual CI or stress runs with `gh run watch <run> --interval 60` (never the default 3 s interval — concurrent agents exhaust GitHub's 5,000 req/hr API limit).
