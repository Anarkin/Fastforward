# ARCHITECTURE

- Only record decisions that tests, lint rules, and tsconfigs cannot express; put enforceable layout, boundary, single-owner, naming, search, and shortcut rules in `app/src/test/`, `app/.oxlintrc.json`, and `app/tsconfig*.json` with their rationale in the test name.
- One concept per file: split a file as soon as it picks up a second concept.

## Decisions

### Text and typography

- `app/src/lib/shared/strings.ts` holds complete sentences, never fragments to concatenate, to support localization.
- In dialogs, place names, paths, branches, hashes, URLs, and keys on separate lines after a plain sentence; elsewhere, embed them in the sentence.
- Use the app font for UI text (names, paths, branches, lists, bars, menus) and monospace for file content, code views, the terminal, their search fields, and hashes (marked explicitly via `hashed()`, never pattern-matched).

### Processes, windows, and native calls

- Treat the page as untrusted because it renders external content: the main process validates every IPC message before acting on it and performs all outbound network access (ambient previews over HTTPS to public addresses only, plus explicit HTTP tool requests).
- Each window is its own `BrowserWindow` with its own page (never child windows), so windows close independently and page code assumes one document.
- Live tab state that must survive reload-triggering settings changes or cross-window tab moves lives in the main process (editor `Text` plus serialized selection/history/place, canvas JSON, terminal screens, HTTP request/response sessions, Paint unsaved captures/blanks and annotation sessions), separate from per-tool `tabView` UI snapshots; HTTP sessions and Paint unsaved images/annotations are omitted from `state.json` across restarts.
- Cross-window tab drag is driven by the main process (not HTML drag-and-drop) so a window follows the pointer and previews in target tab strips; when a window's sole tab hovers another window's tab strip, the source window stays transparent (`opacity: 0`) until drop because hiding or closing it cancels pointer capture and Electron exposes no native move loop.
- Native OS and COM calls go through `koffi` (calling COM via vtables) instead of custom native addons, avoiding per-platform native builds.
- Never let a main-thread `koffi` call dispatch messages to app windows: `koffi` runs on its own stack, where V8 aborts on any JS exception (caught or not). Window moves/resizes, synthetic input, and Windows directory/COM/hotkey/shell-menu calls run off the main thread.

### Page

- `zustand` stores and React components:
  - Batch streaming/posting work in the store; build derived collections in the reducer and keep the store-creating component's subscriptions minimal.
  - Pass as props only what varies per instance or comes from a parent's own state; read the rest from the store, and compose with JSX elements rather than prop-drilling through unused layers.
  - Add `useMemo`/`useCallback` only for real work (list passes, parsing) or a required reference identity.
- Focused text-input cursors are rendered beside the input with CSS anchor positioning and measured in a hidden mirror (wrapping like multiline fields), with the native caret hidden because Chromium paints a block caret under the glyph in the glyph's color and has no configurable bar width.
- App scrollbars are native browser scrollbars (except overflowing Canvas text nodes, which draw cell-canvas thumbs), using stand-in scrollers for self-scrolling views (viewer, terminal, sideways-scrolled text) so look and layout stay uniform; pointer presses snap and glide by rows instead of pixels.

### GPU rendering

- Text views render as glyph cells on WebGPU canvases rather than DOM layout (worst heavy-file viewer frames dropped from 7.8 ms to 2.5 ms); WebGPU was chosen over WebGL to avoid migrating later, even though a 3-draw frame is no faster.
- Monochrome glyphs composite onto their background with per-channel subpixel Porter-Duff `over` (recovering RGB coverage from opaque atlas tiles and blending with `constant` + `one-minus-src`, batched by ink color) so overlapping strokes and subpixel fringes match browser blending without overshooting ink; multi-color tiles (emoji, icons, thumbnails, commit bubbles) fall back to additive/subtractive color deltas, and alpha overlay tiles batch last.
- Pipelines are shared per window (`GPUDevice`); text views and Canvas share a `GlyphAtlas` keyed by font, cell metrics, scale, subpixel offset, and device generation, while each GPU list owns a `RunAtlas`.
- Diff sides, the Editor, and Markdown code blocks draw onto overscanned canvas bands/2D cell margins (clamped to the canvas texture limit) scrolled by the browser so code never tears against surrounding DOM rows.
- Git and Commander lists each render on a viewport-sized WebGPU canvas using the cell engine rather than DOM elements (wheel step over history: 15.2 ms vs 22 ms), redrawn per scroll step rather than on a 3-screen overscanned band (which added ~1.5 ms compositor latency and touchpad lag).

### Dependencies

- `oxlint` over `eslint`: `typescript-eslint` does not support TypeScript 7 yet.
- `shiki` uses the Oniguruma engine so VS Code TextMate scope rules carry over; semantic tokens are omitted because they require an LSP.
- `markdown-it` for Markdown (matches VS Code's preview).
- `mermaid` runs on the page's main thread (not a worker) because it measures text in the DOM.
- `pdfjs-dist` viewer components run directly in the page using a custom `PDFDataRangeTransport`, since PDF.js only issues range requests automatically over HTTP.

## Tools

### Awake

- Headless background tool injecting zero-move synthetic mouse input off the main thread via `koffi` (`SendInput` on Windows, `CGEventPost` on macOS) only after 30 s of system idle, rather than `powerSaveBlocker` (which does not reset OS input-idle counters read by presence apps like Teams); Linux is excluded because Wayland blocks synthetic input injection.

### Capture

- Shares the native global-hotkey hub (`RegisterHotKey` + layout lookup on a dedicated Windows `koffi` worker thread, Carbon `RegisterEventHotKey` + `UCKeyTranslate` layout lookup on macOS, Electron `globalShortcut` fallback on Linux) so non-ASCII bindings like `Ctrl+Í` resolve across active and installed layouts without main-thread message dispatch or macOS Accessibility prompts.
- Uses a frameless live-transparent overlay (no pre-captured static screenshot) without content protection or display-affinity exclusion (so the overlay stays visible over remote desktop and screen-sharing tools like Parsec), keeping `opacity < 1` (`WS_EX_LAYERED`) on Windows so Chromium's occlusion tracker does not blank playing videos behind it; still captures hide visible capture overlays briefly (`50 ms` settle) before grabbing the screen via a Windows GDI `BitBlt` fast path (`koffi`) with `desktopCapturer` fallback, while video recording outsets the recording frame outside the cropped area.

### Sizer

- Background window-resizing tool on Windows and macOS (Linux is excluded because Wayland blocks foreign-window inspection and resizing), sharing the native global-hotkey hub (`Ctrl+Shift+Í` by default) and rendering a reusable sandboxed frameless popup and click-through live resize pill.
- On Windows, runs `DWMWA_EXTENDED_FRAME_BOUNDS` inspection, invisible-border-compensated `SetWindowPos` resizing, and `SetWinEventHook` (`WINEVENT_OUTOFCONTEXT`) live drag tracking on a dedicated `koffi` worker thread (installing `EVENT_OBJECT_LOCATIONCHANGE` only during active move/size drags).
- On macOS, inspects and resizes the focused window off the main thread via `AXUIElement` (`koffi`) using Accessibility permission (prompted only on explicit trigger, never at startup) and polls `CGEventSourceButtonState` + focused window bounds during left-mouse drags for the live resize pill.

### Terminal

- `xterm.js` with its WebGL renderer (no supported DOM fallback, since the app requires a GPU — if WebGL fails, a notice sits over the unstyled DOM renderer `xterm.js` opens with) and `node-pty` for shells.

### Commander

- Lists Windows folders via `NtQueryDirectoryFile` (`koffi` off the main thread) because Node cannot read hidden attributes or sizes of system-locked files like `pagefile.sys`.
- Runs the Windows shell context menu on a dedicated OLE worker thread (keeping modal message dispatch off main-thread `koffi` and supporting OLE copy/paste), and Windows STA COM known-folder, Google Drive cloud-overlay, and Recycle Bin query/empty calls on a dedicated STA worker thread (`windowsComWorker`) for the same stack-safety reason.
- Reads admin-only folders via an elevated helper mode of the app (like Total Commander) rather than restarting the whole app elevated, which would also elevate shells/git and break drag-and-drop with unelevated windows.
- Reads and edits archives via a bundled, pinned 7-Zip CLI rather than a JS library or `7z.dll`, for process isolation and consistent cross-platform format/write support.
- Reads and writes photo/video metadata via a bundled, pinned ExifTool CLI in persistent `-stay_open` mode (rather than JS parsers or native addons), giving unified EXIF/QuickTime/Matroska reads and lossless image/MP4/MOV writes across platforms (shared with Paint on save).
- Batch-resizes/re-encodes images in Change Files via a bounded 2-worker `OffscreenCanvas` pool fed through a single-use main-process route (keeping raw inputs off IPC), with the main process validating headers and copying EXIF/XMP/IPTC via ExifTool.
- Offloads heavy work off main threads: flat-view sorting/filtering (returning index order) and thumbnail decoding run in page Web Workers; duplicate SHA-256 hashing (~3 GB/s on SSDs saturates a core), blocking folder-size walks, and recursive file-search walks run in main-process worker threads (reusing the async lister kept the main thread 80–98% busy: 0.8 s vs 2.9 s on `C:\Program Files`, 8.8 s vs 15.6 s on `C:\Windows`).

### Git

- Shells out to the installed `git` CLI for everything rather than using a library or bundling git.
- Keeps the full commit list in memory in the main process per worktree (not paginated) so total size is known and jumps can target any commit directly.

### Editor

- Uses CodeMirror 6 state, selections, commands, and undo (no `@codemirror/view`) drawn on the GPU cell grid (wheel step over heavy files: 23.9 ms vs 30.7 ms), with typing and IME composition handled via browser `EditContext` rather than hidden DOM inputs.

### Canvas

- Canvas files follow JSON Canvas 1.0; the main process validates/applies edits and writes back preserving untouched JSON so canvases edited in other apps stay intact.
- One canvas cell equals one monospace font cell at 100% zoom (rounded to whole pixels), so canvas layout matches rendered text and intentionally adapts when font or size changes.

### HTTP

- Embeds `components/editing` for raw request bodies and `components/viewer` over in-memory response buffers.

### Paint

- Caches original untouched base image bytes before the first in-place save so repeated `Ctrl+S` writes never double-bake annotations (and canvas resizes stay non-destructive over that base), and renders base images and annotations through one shared Canvas 2D renderer at natural image pixels for both the live zoomed stage and PNG/JPEG/WebP/BMP export (with a pure uncompressed 32-bit BMP encoder), requesting on-demand page renders when closing or quitting with dirty background tabs.
- Flood-fills once on click onto an offscreen canvas (reading back the visible canvas moves Chromium off the GPU and shifts stroke antialiasing relative to export) and stores run-length coverage rather than re-flooding from a seed (so moving objects cannot cause fills to leak).

### Settings

- Renders every setting generically from its schema (`lib/shared/shapes.ts`) under its key with no custom descriptions or per-setting editors, keeping the main process as sole validator (the page sends unvalidated values on commit; refused values stay on the page with reasons while the file stays untouched).
- Applies changes listed in `takenLive` (`boot/settingsApplied.ts`) through live messages and reloads pages for everything else after a typing pause, so a newly added setting forgotten in `takenLive` reloads safely instead of silently failing to apply.
