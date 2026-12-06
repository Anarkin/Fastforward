# WORKFLOW

- How to test, commit and push a change quickly and safely
- These are recommendations, not rules: use your judgement, and say so when you do otherwise
- Keep this file up to date with what you learn along the way

## Fixing

- Write the test of a fix first and watch it fail, then fix it

## Running tests

- Run only what a change reaches, while working and before a commit; the whole suite is CI's
- Run the tests in `app/`; the tests of `src/<path>` are in `src/test/src/<path>`, and those of `scripts/<path>` in `src/test/scripts/<path>`
- While working, run only the test files of what changed, by path: `npx vitest run <files>`; imports don't pick the tests: `strings.ts` and the shared protocols reach nearly every test file, so `vitest related` and `--changed` select almost all of them
- Tests check the app's sentences word for word: after rewording one in `strings.ts`, search `src/test` for the old text and run the files that have it
- Leave the whole suite to CI, which runs it on Windows, macOS and Linux for every push to `main` and every pull request, never locally: after changing the test harness or `vitest.config.mts`, run one file of each project it reaches, and after changing a fixture, the files that use it

### Test files and the programs they start

- A test file is named for the real program it starts, `.git`, `.7zip`, `.shells`, `.system` for any other program of the system, or `.electron` and `.perf` for the built app, which puts it in a project of its own with longer timeouts, left out of `test:unit`; the unit tests fake these programs; a test that starts one its name doesn't claim, or a file that never starts the one it claims, fails, saying so; a module tested both ways has a file of each, as `run.test.ts` and `run.git.test.ts`
- Run a `.git`, `.shells`, `.system`, `.electron`, `.7zip` or packaging test file only when the change is what it tests, by path, never its whole project; while working on one of its tests, run only that test with `-t '<a distinctive part of its name, without + ? ( ) . *>'`, checking it reports 1 passed rather than all skipped, and the whole file once before committing, as its tests may depend on the ones before them
  - `.git`: what runs the installed git: most of `src/tools/git/main/`, `src/tools/editor/main/gitEnding.ts`, `scripts/release.mts`, `scripts/push.mts`, the repositories of `src/test/helpers` and the playgrounds of `scripts/playground/`, which `npm test` leaves to a project of their own
  - `.electron`: what only the running app shows: the window, the preload, the app's protocol, focus, drag and drop, layout, wrapping and styles, the previews, the syntax worker, settings applied as saved, the terminal, quitting; after `npm run build`
  - `.shells`: what starts real shells: the terminal's shells and the login shell `src/boot/shellPath.ts` reads the environment from
  - `.system`: what starts other programs of the system, as `reg.exe`, `taskkill` and esbuild
  - `.7zip`: anything that runs 7-Zip: the `sevenZip*.ts` modules of `src/tools/commander/main/` and the archives of the playground; after `npm run build`, which fetches it
  - packaging, every test of `src/test/build/`: `esbuild.config.mts`, `build/`, the scripts of the terminal command and the Explorer menu

## Committing and pushing

- Look at what you changed in the running app before committing: a screenshot of every state the change branches on, at 100%, 125% and 150%, compared pixel by pixel with the build of the commit before where it should look the same
- Commit only once the checks and the unit tests pass, about 30 seconds, chaining the commit to them from the repo root, naming only your own files: `npm --prefix app run verify:fast && npm --prefix app run build && git add <paths> && git commit -m '<first line>' -m '<bullets, one per line>' -- <paths>`, every bullet in that one second `-m`, a line each, as each `-m` more adds a blank line the hook refuses, and the second `-m` left out when there is no body; for most changes nothing else is needed
- Commit a file that must stay executable, as `.githooks/commit-msg`, by the same chain but with `git add --chmod=+x <path> && git commit -m ...` without paths, once nothing else is staged, as `git commit -- <paths>` takes each mode from the working tree, which on Windows marks nothing executable, and stored the hook as a plain file
- After committing to `main`, run `npm --prefix app run push` in the background; it pushes without force, then watches the CI run of the pushed commit, exiting with 1 when the push fails or as soon as a job of the run has failed, naming the job and the command that reads its log while the other jobs still run, and 2 when it pushed but could not watch CI; when it says a job never got a machine from GitHub, no commit caused it: run the job again as it says, once the run has ended
- Run the chain of a commit and the push never through a pipe such as `tail`, `grep`, `head` or `Select-Object`, as a pipe ends with the code of its last command and hides a failure, and their output is short as it is
- After adding, splitting or slowing down end-to-end files, run `npm --prefix app run durations` once CI of `main` has passed, and commit `src/test/durations.json`, which CI balances its shards by

## When CI fails

- When CI fails because of one of your commits, read the failed job's log, run what failed locally by path, and fix it in a new commit; a failure only on macOS or Linux may pass here, so fix it from the log
- When CI fails in a test of what none of the commits pushed touched, run the failed job again once, `gh run rerun <run> --failed`, once the run has ended, and look into it only when it fails again, or fails a second time over pushes; four such failures in one day each passed a stress run, three of the four runs spent proving it
- Read what a failure of CI logged before stressing it, and when it says too little to find its cause, have the tests or the app log what would, in every run, rather than on a branch of a stress run, so its next failure in CI explains itself: an app that did not quit logs what it still holds every 2 seconds of its quit, and on macOS the test samples its main thread
- Read what an end-to-end test that timed out printed of its apps: their windows, the CPU of their processes, where DevTools paused each page, the steps the test told, and on Windows the native stacks cdb printed; a frame of `electron` names the nearest export, so look up its return address less the start of `electron` in the list of modules in the `electron.exe.sym` of `electron-v<version>-win32-x64-symbols.zip` of the release, whose `FUNC` lines give each function's start and size in hex
- Never run end-to-end files locally to look into a failure of CI: a run here tells nothing of a machine of CI, and one failure looked into here was this machine's own; reproduce it with the stress workflow

## Flaky tests

- Fix a flaky test at its cause, in the app or in the test, never by a retry, a skip or a longer limit, which hide a failure as well as cure it
- Hold a limit of time to what the app does itself, and give what follows outside it, the teardown of Chromium and of the system, a bound only a hang outlasts: the end-to-end tests wait 10 s for the app to log its quit and 30 s more for its process to end, as the busy Macs of CI starved Chromium's teardown past 10 s after the app had quit, while one limit over both failed them and a longer one would have let a quit of the app's own hang
- Reproduce a flaky test before fixing it, as a first guess at its cause was wrong twice: with `npx vitest run <file> -t '<name>' --repeats 20`, or an end-to-end one, whose file starts the app once, by running its file again and again, never by rerunning its project or its CI run; one that fails only in CI, or on a system not at hand, with `gh workflow run stress.yml --ref <branch> -f os=<ubuntu-latest, macos-latest or windows-latest> -f files=<files> -f times=<count>`, which shares the runs between 5 machines of that system at once, or as many as `-f jobs=<count>` asks, and stops them all at the first failure, or runs every time with `-f every=true` to measure how often they fail, from a branch pushed for it and deleted after
- Stress on Linux or Windows rather than macOS when the test failed there too, or when it fails on every system: a machine of macOS took 5 to 15 minutes to start a third of the time in one day, or never started, and one of Linux or Windows a few seconds; push nothing to `main` while 5 jobs of macOS stress, as CI waits for the machines they hold
- Stress a test that fails only in CI first by its file alone, a run taking seconds, and only once that never fails by every file of the shard its job ran, a run of which took 7 to 9 minutes on macOS: a menu that never settled failed 3 runs of 5 of its shard on Windows yet none of its file alone, while a click on a list scrolled under it failed 2 of 30 runs of its file alone
- Run as many times as the rate a test failed at asks, `ln(0.05) / ln(1 − rate)` for 95%: about 4 to see or to rule out a failure of 60%, 20 of 14%, 60 of 5% and 180 of 1 in 60, the runs before a fix measuring the rate and those after proving it; below a few percent, find the mechanism from logs or a reproduction made at will rather than by more runs
- The unit tests share their workers, a file after another in one, their order shuffled each run by a seed it prints: a file that leaves a global, an environment variable, the working folder, an export of a built-in module or an act of React changed fails at its end, naming it; a unit test that fails only after other files is reproduced with `npx vitest run --project unit --maxWorkers=1 --sequence.seed=<seed> <the files>`, which runs them in one worker in that order

## Measuring performance

- Measure in `app/` with `npm run perf -- --runs=<count> --against=<commit> <files> -t '<part of a name>'`; `scripts/perf.mts` and the scenarios of `src/test/perf/` say the rest, their switches the `FASTFORWARD_PERF_` variables they read
- Measure a change to how text is drawn over the heavy files of `scripts/playground/heavyFiles.mts` too, each made the worst case of one cost and `nemesis.js` of all of them in every line, kept in the `perf` folder of the playground of files to look at, in the viewer, the editor, the diff and the git tab, with `src/test/perf/heavy.perf.test.ts -t '<file>.*<wrapped or unwrapped>.*<view> <scenario>'`, as files of ordinary code and prose hid what a screen of tokens, of tabs or of wide characters costs; another file is measured the same way with `FASTFORWARD_PERF_FILE` and `src/test/perf/file.perf.test.ts`
- Compare only with `--against`, at the refresh rate the table names, one run at a time with nothing else working the machine
- Start from `Main work a step ms`, which counts the work between the frames too: `Frame work` misses it, and `Janky %` rises as work moves into the frames and falls while something animates on the compositor
- Hold a scenario to having moved what it measures, as one that moved nothing looks fast
- Prove a cause with the cheapest hack, measured against the commit, before building its fix

## Lessons learned

- When a mistake cost a second try, add a lesson here: what to do instead, and why
- When a test can check it, add the lesson as a test in `app/src/test/lessons.test.ts` instead

### Lessons

- Write over a file the app watches with `writeOver` or `writeWhenFree`, never by emptying it first
- Press a key only once what handles it has the focus
- Take what a page shows for settled with `untilSettled`, never after a sleep or two reads alike, and with `untilDrawnSettled` from reads after a frame drawn when it is what the page left on screen, as a page whose frames stalled on macOS ran no scroll listener for a second and was read between rows
- Wait for two frames with `onceTwoFramesDrawn` before each place read of what glides, as a slow machine of CI may draw no frame for half a second, and a glide it paused is read as one at rest
- Read a place a page shows only for a moment, as where a touchpad stroke is held for 120 ms before it settles, from the places the page painted, recorded at each frame in the page as `recordPainted` does, never from reads of the test in between, as the reads of a diff on a busy machine of CI missed the place held and the glide after it, which the page had painted
- Read a picture of a window taken by `capturePage` only once it shows a stamp the page painted after it was asked for, as `shot` of `cursorAppFixtures.ts` does, as it copies the last frame the page drew, and a test of the cursor on macOS read the character the test before had left under the block
- Start no installed program a test doesn't need, as `gh`, whose first start took 9 seconds in CI
- Rely on no window width, frame rate or speed of the machine
- Compare positions and sizes within a fraction of a pixel, never exactly: CI runs Windows at 125% and the rest at 100%, nightly at 150% and 175%, while other screens scale by other fractions
- Run a test that measures the page under a condition CI lacks, as another screen scale, before trusting it
- Search every end-to-end file for the buttons, bars and lists a new control or group of F1 joins, and run each one found before pushing, as picking them by their topic missed four files that failed on every system in CI
- Read every failed job of a CI run once it has ended, not only the one `push` names first, as it stops at the first; one fix pushed for one job left the same failure in three others
- Close an app a test of your own starts in a `finally`, as one that timed out first left its windows open
- Record what a page shows only for a moment, as the opening, from the start of the page by a preload that a hook given to Electron with `-r` registers on the session before `ready`, as `openingWatch.ts` does, never by waiting for it, as the page's own start can keep its main thread from a wait until it is gone, nor by an init script added once the app is launched, as the first page loaded before one on Linux
- Wait for a folder the app changes to hold all it leaves, never read it once the first file shows, as the commander links a file copied or renamed under its new name before it unlinks the old one, and a test read a copy's `.part` beside it
- Start each end-to-end test of a shared app from a state of its own in a `beforeEach`, never from where the test before it left off, as one failure inside a folder failed the two tests after it, which looked for their folders there, and one left in thumbnails failed the 7 after it
- Take no failure of CI for flaky before a stress run of its file, and of its shard if the file alone never fails: a menu that never settled froze the page in 3 runs of 5 of its shard on Windows, yet passed every run of its file alone, and was taken for flaky
- Take the rows and tiles a list draws on its canvas for those in sight, never for every one it lists: a side of the commander scrolled to its last tile rests a whole row down, so a test that waited for all 8 tiles failed every night at 150% and 175%, and on macOS once its 1024 by 737 window fell 12 pixels short, and scroll a list to a row out of sight before clicking it, as opening C:\ scrolled to the folder the side came from and left Documents and Settings above the rows in sight at 175%
- Point a test only at what is in sight in the smallest window CI opens, about 1097 by 589 at 175% on its 1920 by 1080 screen, and have the helper that finds the point fail once it falls outside the view, as three canvas tests clicked below the canvas at 175% and timed out waiting for nodes never placed
- Watch a run of CI or stress with `gh run watch <run> --interval 60` or a check a minute, never the default watch, which asks every 3 seconds: three agents watching their stress runs used up the 5000 calls an hour of GitHub's API, and every `gh` command failed for a quarter of an hour
- Count a test that skips on some system in `src/test/skipped.json` in the commit that adds it, as CI's skipped job compares the counts only once every shard has passed, so two commits of tests of Windows alone failed it a run or two after they landed
- Show the view a `finally` reads before it reads it, as a failure may have left another one shown: a `finally` that waited on the rows of the commander while a diff stayed shown hid the real failure, a selection lost, behind a timeout of its own
- Take no placeholder of a list still reading for a row it shows: a git tab reading on a busy machine drew 20 placeholder rows under Reading…, and a test that counted them measured the height of its list before the commits came
- Wait for a window sized by a test to be narrower or wider than it was, never as wide as asked: at 125% a window standing between two device pixels, as one on the second screen here at 2370 pixels, came out a device pixel wider than asked, and a test that waited for 500 waited for ever on 502
- Stress a change to how lists scroll or lay out on the machines of CI before pushing it, by its files with `stress.yml`, as a pass here proves nothing at the sizes CI's 1920 by 1080 screen gives its windows: a snap of the rows passed 8 runs here, 4 of them in a window sized as CI's, and failed 3 of 3 runs in CI, a held scrollbar button moving the commit list back and forth for ever
- Take no missing line of the log for a step the app never took before reading what logs it: the app drops a line of the page that repeats the one before it, so a reload laid out as the last one logged no layout, and a page taken for stalled 33 s had come back at once
- Name in the brief of every agent that adds a test the steps a commit of it needs beyond the code, as counting a skip in `src/test/skipped.json` and lowering the count of sleeps, as an agent that added two tests of Windows alone failed CI's skipped job after every test passed
