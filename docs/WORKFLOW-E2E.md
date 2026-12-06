# WORKFLOW-E2E

Guidelines for writing and debugging `*.electron.test.ts` end-to-end tests and `app/src/test/e2e/` helpers.

## Waiting for the page

- Wait for settled UI with `untilSettled`, or `untilDrawnSettled` (with a callback returning `DrawnRead<T>` via `onceDrawn(page)`) when verifying what was left painted on screen — macOS frame stalls can pause scroll listeners for ~1 s and fool plain `untilSettled`. Never use fixed sleeps or two equal reads (`app/src/test/e2e/waits.ts`).
- For gliding scrolls or brief states (such as a touchpad hold before settling), record painted positions per frame via `recordPainted` (`app/src/test/e2e/scrollingPlaces.ts`), measure stalls from frame-drawn timestamps rather than test polls, and wait two frames via `onceTwoFramesDrawn` (`app/src/test/e2e/waits.ts`) before reading each gliding position.
- Before inspecting a `capturePage` image, wait for a fresh stamp painted after the request (as `shot` / `shotShowing` in `app/src/test/e2e/cursorAppFixtures.ts` do), since `capturePage` can return the previous frame.
- To observe startup/opening states, use an Electron `-r` hook that registers a session preload on `ready` (as `app/src/test/e2e/openingWatch.ts` does) — waiting from the test or adding an init script after launch misses fast first loads.
- Press keys only once the target handler has focus, and click list rows only once settled (as `fileRow` in `app/src/test/e2e/fileRows.ts` and `commitRow` in `app/src/test/e2e/commitRows.ts` do).
- Do not mistake loading placeholders (e.g. git placeholder rows under `Reading…`) for loaded rows.
- Wait for the complete final directory state after file operations rather than stopping on the first file seen (Commander links the new name before unlinking the old one, and copies use `.part` files).

## Windows, scales, and viewports

- Never assume a specific window width, frame rate, or exact pixel value — compare positions and sizes within a fraction of a pixel. CI runs Windows at 125% (other OSes at 100%) and nightly `scales.yml` runs Windows at 100%, 150%, and 175% on 1920×1080; test locally at scales CI doesn't run on PRs when measuring layout.
- Keep pointer targets inside the smallest CI viewport (~1097×589 CSS px at 175% on 1920×1080), and make target-finding helpers fail explicitly if a point falls outside the view.
- GPU-drawn lists and tile grids render only visible items — scroll an off-screen row or tile into view before clicking or asserting on it.
- When resizing a window in a test, wait for it to become wider or narrower than before rather than matching an exact pixel width (at 125%, device-pixel rounding can make a 500 px request land on 502 px).

## State, files, and programs

- Reset shared-app state in `beforeEach` so a failure in one test never cascades into later tests.
- In `finally` cleanup, switch back to the view being queried and release any held mouse buttons so an earlier failure in another view cannot mask the real error or hijack the next test.
- Close any app a test launches inside a `finally` block using `closeOrKill`.
- Write watched files with `writeWhole` (atomic replace) or `writeOver` (in-place when size and identity must be preserved) from `app/src/test/helpers/fixtures.ts` — never `writeFileSync` or `writeWhenFree`, which truncate first and let the app observe an empty file.
- Avoid spawning unrelated installed programs in tests (e.g. `gh`, whose cold start takes seconds in CI).
