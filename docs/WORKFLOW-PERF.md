# WORKFLOW-PERF

Guidelines for measuring performance and interpreting `*.perf.test.ts` benchmarks.

- Run from `app/`: `npm run perf -- --runs=<count> --against=<commit> <files> -t '<part of name>'` (CLI flags live in `app/scripts/perfRuns.mts`; `FASTFORWARD_PERF_*` environment switches live in `app/src/test/perf/`).
- For text-rendering changes, also run `src/test/perf/heavy.perf.test.ts -t '<file>.*, <wrapped|unwrapped>.*<view> <scenario>'` across viewer, editor, diff, and git. It generates worst-case files from `app/scripts/playground/heavyFiles.mts` — including `nemesis.js`, which combines all worst-case text costs in every line (the files playground also places copies in its `perf/` folder for visual inspection). Measure any arbitrary file with `FASTFORWARD_PERF_FILE=<path>` and `src/test/perf/file.perf.test.ts`.
- Always compare with `--against=<commit>` at the table's refresh rate, one run at a time on an otherwise idle machine.
- Start from `Main work a step ms`, which includes between-frame work that `Frame work p50/p95 ms` misses; `Janky %` rises as work moves into frames and falls during compositor animations.
- Verify the scenario actually moved what it measures — a scenario that scrolled nothing looks fast.
