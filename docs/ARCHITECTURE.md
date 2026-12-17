# ARCHITECTURE

- Only record what tests, lint rules, and tsconfigs cannot express; put enforceable rules there instead, with their rationale in the test name.
- Folder layout, import boundaries, single-owner rules, and naming/search/shortcut invariants live in the top-level suites under `app/src/test/`, `app/.oxlintrc.json`, and `app/tsconfig*.json`.
- One concept per file: split a file as soon as it picks up a second concept.

## Decisions

### Text and typography

- `app/src/lib/shared/strings.ts` holds complete sentences, never fragments to concatenate, to support localization.
- In dialogs, place names, paths, branches, hashes, URLs, and keys on separate lines after a plain sentence; elsewhere, embed them in the sentence.
- Use the app font for UI text (names, paths, branches, lists, bars, menus) and monospace for file content, code views, the terminal, their search fields, and hashes (marked explicitly via `hashed()`, never pattern-matched).

### Processes, windows, and native calls

- Treat the page as untrusted because it displays external content: the main process validates every IPC message before acting on it, proxies ambient preview web fetches (Markdown images and Canvas link titles) over HTTPS to public addresses only, and runs explicit user-initiated HTTP tool requests solely in the main process (`boot/httpRequests.ts`) so a compromised page has no direct network path.
- Each window is its own `BrowserWindow` with its own page (not `window.open`), so windows close independently and page code assumes one document.
- Live tab document/session state that must survive settings reloads or cross-window tab moves lives in the main process (editor `Text` plus serialized selection/history/place, canvas JSON, terminal screens), separate from per-tool `tabView` UI snapshots, because saving settings reloads pages and tabs move between windows by ID.
- Cross-window tab drag is driven by the main process (not HTML drag-and-drop) so a window follows the pointer and previews in target tab strips; when a window's sole tab hovers another window's tab strip, that source window stays transparent (`opacity: 0`) instead of hidden or closed until drop, because hiding or closing it cancels pointer capture and Electron exposes no native move loop.
- Native OS and COM calls go through `koffi` (calling COM via vtables) instead of custom native addons, avoiding per-platform native builds.
- Never let a main-thread `koffi` call dispatch messages to the app's windows: `koffi` runs on its own stack, where V8 aborts the process on any JS exception (caught or not). On Windows, window moves and resizes run on a `koffi` thread.

### Page

- `zustand` stores and React components:
  - Keep all posting/streaming actions and their batching in the store.
  - The component creating a store subscribes to as little of it as possible; selectors return the narrowest primitive or stable reference, with derived collections built in the reducer.
  - Pass as props only what varies per instance or comes from a parent's own state; read the rest from the store, and compose with JSX elements rather than prop-drilling through more than one unused layer.
  - Add `useMemo`/`useCallback` only for real work (list passes, parsing) or a required reference identity.
- Focused text-input cursors are rendered beside the input with CSS anchor positioning so they follow the input wherever it moves, measured in a hidden mirror (one that wraps like the field where it holds several lines), with the native caret hidden because Chromium paints a block caret under the glyph in the glyph's color and has no configurable bar width.
- App scrollbars are native browser scrollbars (except overflowing text nodes inside Canvas, which draw cell-canvas thumbs), using stand-in scrollers for self-scrolling views (viewer, terminal, sideways-scrolled text) so layout and look stay uniform; the page intercepts scrollbar pointer presses to snap and glide by rows instead of pixels.

### GPU rendering

- Text views render as glyph cells on WebGPU canvases rather than DOM layout (style/layout/paint took most main-thread time on heavy files: worst viewer frames dropped from 7.8 ms to 2.5 ms); WebGPU was chosen over WebGL to avoid migrating later, even though a 3-draw frame is no faster.
- Monochrome cell glyphs are composited onto their background with per-channel subpixel Porter-Duff `over` (recovering RGB coverage from the opaque atlas tile and blending with WebGPU `constant` + `one-minus-src`, batched by ink color) so overlapping strokes and adjacent subpixel fringes combine as the browser blends them without overshooting the ink color; multi-color tiles (color emoji, list icons, thumbnails, and commit bubbles) fall back to additive/subtractive color deltas, and overlay tiles (such as rounded Commander thumbnail checkboxes painted on an alpha-enabled offscreen scratch canvas) are batched last and alpha-blended directly over the thumbnail.
- Pipelines are shared per window (`GPUDevice`); text views and Canvas share a `GlyphAtlas` keyed by font, cell metrics, scale, subpixel offset, and device generation, while each GPU list owns a `RunAtlas`.
- Diff sides and the Editor draw onto overscanned vertical canvas bands (0.5-viewport redraw guard, up to 1-viewport margin clamped by the 8192 px canvas limit) scrolled by the browser so code never tears against surrounding DOM rows (headers, notes, images, hunk dividers); Markdown code blocks use up to a 24-row × 48-column 2D cell margin (clamped by the 8192 px limit) around the visible rect for the same reason.
- Git and Commander lists (commits, files, details, thumbnails) each render on a viewport-sized WebGPU canvas using the cell engine rather than DOM elements (wheel step over history: 15.2 ms vs 22 ms), redrawn per scroll step rather than on a 3-screen overscanned band (which added ~1.5 ms compositor latency and touchpad lag).

### Dependencies

- `oxlint` over `eslint`: `typescript-eslint` does not support TypeScript 7 yet.
- `shiki` uses the Oniguruma engine so VS Code TextMate scope rules carry over; semantic tokens are omitted because they require an LSP.
- `markdown-it` for Markdown (matches VS Code's preview).
- `mermaid` runs on the page's main thread (not a worker) because it measures text in the DOM.
- `pdfjs-dist` viewer components run directly in the page (not an iframe) using a custom `PDFDataRangeTransport`, since PDF.js only issues range requests automatically over HTTP.

## Tools

### Awake

- Runs as a headless background tool injecting zero-move synthetic mouse input via `koffi` (`SendInput` off the main thread on Windows, `CGEventPost` on macOS) only after 30 s of system idle time, rather than `powerSaveBlocker` (which does not reset OS input-idle counters read by presence apps like Teams); Linux is excluded because Wayland blocks synthetic input injection.

### Capture

- Registers the global capture shortcut on Windows in a dedicated `koffi` worker thread pumping `GetMessageW` (`RegisterHotKey` + `ToUnicodeEx` / `VkKeyScanExW` across `GetKeyboardLayoutList` so non-ASCII layout keys like Hungarian `Ctrl+Í` resolve to their physical key such as `VK_OEM_102` even when `VkKeyScanExW` reports an `AltGr` chord first or another layout is active, without main-thread `koffi` message dispatch), falling back to Electron's `globalShortcut` on macOS and Linux.
- Opens its frameless live-transparent selection and recording overlay across the full physical monitor (`GetMonitorInfoW` / `SetWindowPos`, with `opacity: 254 / 255` on Windows to set `WS_EX_LAYERED` so Chromium's `NativeWindowOcclusionTrackerWin` does not mark underlying browsers occluded and blank playing videos, excluded from screen capture on Windows via `SetWindowDisplayAffinity(WDA_EXCLUDEFROMCAPTURE)`, mapping viewport selection coordinates through `ClientToScreen` and `GetClientRect` without pre-capturing a static screenshot) in an isolated partition session (`session.fromPartition('capture', { cache: false })`) so `display-capture` permission and `setDisplayMediaRequestHandler` are granted solely to the active overlay while main app windows remain locked down; still image captures use a direct cropped Windows GDI `BitBlt` fast path via `koffi` with `desktopCapturer` fallback, then play a click-through GPU-composited twin-curtain shutter over the captured rectangle before focusing Paint.

### Terminal

- `xterm.js` with its WebGL renderer (reloaded on context loss with bounded backoff; no supported DOM fallback, since the app requires a GPU — if WebGL fails, a notice sits over the unstyled DOM renderer `xterm.js` opens with) and `node-pty` for shells.

### Commander

- List Windows folders with `NtQueryDirectoryFile` via `koffi` off the main thread, because Node cannot read the hidden attribute or sizes of system-locked files like `pagefile.sys`.
- Run the Windows shell context menu on a dedicated OLE-initialized worker thread (avoiding modal message dispatch on main-thread `koffi`, keeping the app responsive, and supporting OLE shell copy/paste) that owns its message window and COM objects and pumps messages between menus; run Windows STA COM known-folder (`SHParseDisplayName`) and Google Drive cloud-overlay queries on a dedicated STA worker thread (`windowsComWorker`) for the same stack-safety reason.
- Read admin-only folders via an elevated helper mode of the app (like Total Commander) rather than restarting the whole app elevated, which would also elevate shells/git and break drag-and-drop with unelevated windows.
- Read and edit archives via a bundled, pinned 7-Zip CLI rather than a JS library or `7z.dll`, for process isolation and consistent cross-platform format/write support.
- Read and write photo and video metadata via a bundled, pinned ExifTool CLI running in persistent `-stay_open` mode (rather than JS parsers or native addons), giving unified EXIF/QuickTime/Matroska reads and lossless image/MP4/MOV date writes across platforms; `boot/commanderHost.ts` alone wires `exifTool*` into Commander's `MediaMetadataAccess` interface.
- Batch-resize and re-encode images in Change Files via a bounded 2-worker Chromium `OffscreenCanvas` pool (`imageResizeWorker.ts`, served through a single-use scoped main-process route so raw inputs avoid IPC), with the main process verifying magic bytes and parsed header dimensions, copying EXIF/XMP/IPTC onto an isolated temp file via ExifTool (resetting `Orientation=1`, updating EXIF dimensions, stripping stale thumbnails and mismatched ICC profiles), and committing atomically via `saveFile` (`ReplaceFileW` + concurrent-edit check) or `renameUnlessTaken`.
- Offload heavy work off main threads: flat-view sorting/filtering and thumbnail decoding run in page Web Workers (flat view returns index order); duplicate SHA-256 hashing (~3 GB/s on SSDs saturates a core), blocking folder-size walks, and recursive file-search walks run in main-process worker threads (reusing the async lister kept the main thread 80–98% busy: 0.8 s vs 2.9 s on `C:\Program Files`, 8.8 s vs 15.6 s on `C:\Windows`).

### Git

- Shell out to the installed `git` CLI for everything rather than using a library or bundling git.
- Keep the full commit list in memory in the main process per worktree (not paginated) so total size is known and jumps can target any commit directly.

### Editor

- Uses CodeMirror 6 state, selections, commands, and undo (no `@codemirror/view`) drawn on the GPU cell grid (wheel step over heavy files: 23.9 ms vs 30.7 ms), with typing and IME composition handled via browser `EditContext` rather than hidden DOM inputs.

### Canvas

- Canvas files follow JSON Canvas 1.0; the main process validates/applies edits and writes back preserving untouched JSON so canvases edited in other apps stay intact.
- One canvas cell equals one monospace font cell at 100% zoom (rounded to whole pixels), so canvas layout matches rendered text and intentionally adapts when font or size changes.

### HTTP

- One tab holds one ephemeral request session in the main process (surviving settings reloads and cross-window tab moves, omitted from `state.json` across restarts), embedding `components/editing` for raw bodies and `components/viewer` over in-memory response buffers, with network requests isolated in `boot/httpRequests.ts`.

### Paint

- Holds unsaved screenshot and blank new-image PNG buffers and per-tab live annotation sessions (objects, the area of a resized canvas, pasted image assets with per-tab count and byte caps, revisions, and original untouched base image bytes cached before first in-place save so repeated `Ctrl+S` writes never double-bake objects) in the main process keyed by tab ID, surviving settings reloads and cross-window tab moves while staying omitted from `state.json` until saved.
- Renders base images and annotations (`pencil` strokes, unified `box` rectangles/text, pasted `image` objects, and `fill`s) through a single shared Canvas 2D renderer at natural image-pixel coordinates for both the live zoomed stage and PNG/JPEG/WebP/BMP export (with a pure uncompressed 32-bit BMP encoder), requesting on-demand renders from the page when closing or quitting with dirty background tabs.
- Makes a new image only once its page has measured the view (`unsized` until `sizeBlank`), as the page alone knows the room its sidebar, bars and resize handles leave, so it fills the view at 100% to the device pixel.
- Keeps a resized canvas as an area around the untouched base image (offset, size, and the theme's background as of the first resize), moving objects with its top left so every coordinate stays in canvas pixels; what a cut hides is kept, so extending the canvas again in the same session brings it back.
- Flood-fills once on click, over the picture drawn apart rather than the canvas shown, as Chromium moves a canvas read back a few times off the GPU and then smooths its strokes otherwise than the file saved, and keeps how far each pixel is covered as run lengths, rather than as a seed filled anew on each draw (which would leak over the picture once a rectangle around it moved); fills of many pieces are drawn from a bitmap made once.
- Puts a fill right under the objects that meet its edge and takes it whole below their blended pixels and fading into their solid ones, so those blend with the fill rather than with what was there before and the fill is smooth once moved; each blended pixel goes to the side that reaches it first from the faintest up, the outside stopping at nearly solid ones, so corners between strokes and the few pixels they wall in are filled too; over edges in the image itself it takes exactly the pixels flooded, as nothing tells a blended edge from a thin line there.

### Settings

- Draws every setting from the shape its schema tells of itself (`lib/shared/shapes.ts`), so a setting added to `settings.json` and its schema is editable as it is, under its key with no name or description of its own, and no setting has an editor of its own; an object of exactly a `light` and a `dark` side is drawn in one row, whatever it holds.
- Keeps the main process the one that says what is valid: the page sends each value as typed, and a refused one stays on the page with the reason while the file stays as it was.
- Applies a change through the messages pages take live, and loads the pages again only for what they read as they load (the stylesheet, the options of the terminal, git, diff and taskbar settings), once nothing is typed for half a second; a setting not listed as taken live in `boot/settingsApplied.ts` loads them again, so one forgotten there is applied late rather than never.
