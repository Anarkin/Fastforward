# ARCHITECTURE

- Only what nothing else can express is recorded here: a rule a test, a lint rule or a tsconfig can check belongs there instead, its reason in the name of its test

## Folders

- What each folder holds and what may import what are the tests of `app/src/test/architecture.test.ts` and `app/src/test/components.test.ts`, with the lint rules and the tsconfigs keeping each side from importing the other
- A file holds one concept: split it along its concepts once it takes a second

## Decisions

- The i18n dictionary, `app/src/lib/shared/strings.ts`, holds whole sentences, never parts to join, to support localization and globalization
- A dialog names the names, paths, branches, hashes, URLs and keys it is about on lines of their own after a sentence without them, the rest naming them in their sentence
- The page is not trusted: the main process checks everything the page sends before it acts on it, as the page shows content from outside the app
- Each window is a `BrowserWindow` loading a page of its own, rather than windows opened from one page, so a window can close without the others and no page code needs to know which document it draws in
- A tab dragged out of its row is run by the main process, as Chrome runs it, rather than by HTML drag and drop, so a window follows the pointer and the tab shows in the row it is dragged over; the window the tab left is kept see-through rather than hidden until the drop, as hiding or closing the window the pointer was pressed in ended the drag, and Electron has no move loop of the system to hand the window to
- In the `zustand` stores of the page: a store holds every action that posts, streams included, and any batching of them; the component that makes a store reads as little of it as it can, leaving the rest to its children; selectors return the narrowest slice, a primitive or a stable reference, never a whole sub-state of which only part is used, collections built in the reducer; a component takes as props what differs between its uses or comes from its parent's own state, and reads the rest from the store, passing elements rather than props down, none through more than one component that doesn't use it; new memos only for an obvious cost, as a pass over a list or a parse, or an identity something depends on
- The cursor of the text box with the focus is drawn by the page beside it, anchored to it by CSS anchor positioning, so it follows the box wherever it moves, the box's own caret hidden, as Chromium draws a block caret under the character in the character's own color and has no width for its bar
- Every scrollbar is one of the browser rather than drawn by the page, so it takes its strip from the layout and looks alike in every tool, a view that scrolls by itself, as a file viewed, the terminal and a text scrolled sideways, standing a scroller of the browser in for its scrollbar; the page takes the presses on a scrollbar itself, as the browser steps and jumps by pixels, knowing nothing of rows, gliding or snapping
- Use `oxlint` instead of `eslint`, because `typescript-eslint` does not support TypeScript 7 yet
- Use `shiki` with its Oniguruma engine, the TextMate grammars and engine VS Code uses, so scope rules carry over from VS Code; semantic tokens are left out, as they need a language server
- The text of every view is drawn as cells on a canvas of the GPU, each glyph drawn once into an atlas, much as the terminal draws its screen, rather than as elements the browser lays out, as style, layout and paint were two thirds to four fifths of the main thread's work over the heavy files, and as cells the viewer took 2.5 ms at its worst frames over them rather than 7.8
- A glyph of the cells is drawn on the ground it stands on and added to the screen as what it changed of that ground, so the subpixel edges of two glyphs that meet add up as the browser blends them, rather than cut out of its ground and laid over the screen, which dropped the edge of one where two met
- The cells are drawn with WebGPU, the newer way a page draws with the GPU, rather than with WebGL, which the terminal draws with, taken from the start so the engine is never moved to it later, though a frame of three draws is no faster by it
- The canvases of a window share one atlas of glyphs and one set of pipelines, each view shown having a canvas of its own
- The code of a diff is drawn on a canvas for each side, which holds the rows in sight and half a screen or more above and below them and is scrolled by the browser with the list, drawn anew only once the list comes near its edge, rather than on one canvas as large as the view drawn anew at each step, as the viewer has, since the diff scrolls a list of rows of many kinds by the browser, the headers of files, the notes, the images, the dividers of hunks and the hatching of a side without a line, and a canvas that moved a frame after them would tear from them
- The lists of git and the commander, the commits, the files and the details and thumbnails of a side, are drawn on one canvas of the GPU each by the engine of the cells, rather than as elements the browser lays out, so every list of the app is drawn by one engine; the canvas is as large as the view and drawn anew at each step of a scroll, rather than a band of rows three screens tall that the browser scrolls with the list, which cost the compositor a millisecond and a half more each frame to present and a touchpad half as long again to reach the screen, and a step of the wheel over the history of the app took 15.2 ms of main work rather than 22 as elements
- Markdown is rendered with `markdown-it`, which VS Code's preview uses too
- Mermaid diagrams in Markdown are drawn with `mermaid` on the page's main thread, as VS Code's preview draws them, since it measures text in the DOM and can't run in a worker
- PDFs are drawn with the viewer components of `pdfjs-dist` inside the page, not in an iframe; the page reads a PDF through PDF.js's range transport, as PDF.js asks for ranges itself only over HTTP

## Tools

### Git, `git`

- Use the installed `git` CLI for everything, rather than a library or a git bundled with the app
- The commit list is kept whole by the main process per worktree, rather than read a page at a time as it scrolls, so the list knows its full size and locations can jump to any commit's position

### Commander, `commander`

- Folders are listed on Windows with `NtQueryDirectoryFile` through `koffi`, off the main thread, as Node can't read the hidden attribute or the size of files the system holds open, such as `pagefile.sys`
- Native calls go through `koffi`, COM interfaces too, called through their tables of functions, rather than an addon of our own, which would need a compiler and binaries built for each platform; the menu of Windows runs its own message loop on the main thread, as Explorer's does, so the app waits while it is open
- Folders that need an administrator are read by a helper, the app itself started elevated in a mode of its own, as Total Commander does, rather than by restarting the app elevated, which would elevate the shells and git too and cut off drag and drop with other windows
- Archives are read with the command line of 7-Zip, shipped with the app at a pinned version, rather than a library such as `@zip.js/zip.js` or `7z.dll` through `koffi`, as one program reads every format a file manager meets, alike on every platform, edits those it writes, and runs in a process of its own
- Flat view sorts and filters its files in a worker of the page, which hands back their order as indexes, as sorting millions of files on the page's main thread would stall every tool for seconds
- Duplicate files are hashed in worker threads of the main process, as hashing at the speed of an SSD, about 3 GB/s for SHA-256 on one core, would keep its main thread busy most of the time
- Folder sizes are counted in worker threads of the main process, each walking folders with blocking calls, as the main thread was busy 80 to 98% of a count through the lister, a count of `C:\Program Files` took 2.9 s rather than 0.8 s and one of `C:\Windows` 15.6 s rather than 8.8 s

### Editor, `editor`

- The editor keeps the state of CodeMirror 6, the text edited, its changes, its selections, its undo and its commands, and none of its view: the text is in no element of the page, every character seen is drawn as cells, as the viewer and the diff draw theirs, and every place on screen, of a cursor, of a press of the pointer, of a row up or down, of where a line wraps, is worked out on the grid of the cells, from an index of the rows of the text that counts the rows of each part of the text once and keeps the count of every part a change leaves as it was, so the height and the width the browser scrolls through are those of the whole text before a line of it is drawn; what is typed, and what an input method composes, comes through an EditContext of the browser on the empty element that takes the focus, and the keys, the clipboard and the pointer are taken by the editor itself; the view of CodeMirror kept the text around the screen in elements nothing saw, which the browser styled and laid out again as it scrolled, guessed the height of every line it had not drawn, which the editor patched in its inner state, in three places, to keep the scrollbar still, and wrapped and placed that hidden text its own way, which every line had to be held to the grid against, so over the heaviest file, against that view, a notch of the wheel took 23.9 ms of main work rather than 30.7 and 22 rather than 29.4 with its lines wrapped, the scrollbar dragged 8.3 rather than 14.5, a key typed 11.6 rather than 14.3 with 3% of its frames janky rather than 28%, and 50 MB of code wrapped are counted in a quarter of a second, a second where every line wraps
- The code edited is colored by `shiki` in the worker of the colors, with the grammars of the viewer and the diff, rather than by CodeMirror's Lezer grammars, so the three color alike
- The text edited lives in the main process, as CodeMirror's `Text` with its undo history kept as JSON, as saving the settings reloads every page and a tab moves to another window by its id, so the page can't own it

### Canvas, `canvas`

- A canvas is read as JSON Canvas 1.0, the open format of Obsidian's Canvas, by the main process, which leaves out a node or an edge it can't read rather than refusing the file, so a canvas another app wrote opens with all of it that can be drawn
- A cell of a canvas is as many pixels of the file as the cell of the monospace font of the settings at 100%, in whole pixels, rather than a cell of a size of its own, so a canvas is laid out in the cells it is drawn in, and looks otherwise with another font or size
- The lines of the nodes and edges of a canvas are box-drawing characters drawn by the canvas as rects of whole device pixels, their joints worked out from the lines of each cell, each arm of a cell in the color of the line it belongs to, so two lines crossing keep a color each, as the terminals draw them, rather than glyphs of the font, whose │ and ║ are shorter than a row at a line height of 1.5 and left gaps between rows
- The text of a canvas, of a node, of the label of a group and of an edge, is laid out and drawn by the engine of the views, its rows wrapped as the views wrap them, its places worked out by the code the editor works them out with and its rows drawn by the row drawing of the views, rather than by a layout of its own, which gave an emoji one cell and a cursor one cell over a wide character; each text starts on a whole device pixel and steps its columns from there, as the text of a view does, and is drawn only in the stretches of a row whose cells it owns, the topmost node or label owning a cell, as the nodes of a canvas overlap and a view's text never does; a test compares a node with the viewer, pixel by pixel where both texts start at the same part of a device pixel and cell by cell where they don't
- The canvas of a tab lives in the main process as the JSON of its file, every field and node it can't read kept, the page applying none of its edits but drawing what it moves while it moves it and sending the edit once let go, and the text typed into a node change by change, drawing it as typed, the main process joining the changes of one typing into one undone at once, which the main process checks and applies, as saving the settings reloads the page and a tab moves to another window, and is written back as its file was, so a canvas another app wrote stays as it wrote it but for what was changed
- A canvas is laid out as a screen of the cells in view, its groups first, then its edges, then its other nodes over them, then the joints, arrows and labels of the edges, so a node covers an edge running under it, and an edge still meets the side it leaves

### Terminal, `terminal`

- Use `xterm.js` with its WebGL renderer on the page and `node-pty` for the shells, as VS Code does
- The canvases of `xterm.js` take their CSS size from their size in device pixels, as it rounds that to whole CSS pixels, so the browser stretched them by a fraction of a pixel, blurring what they show further from their left edge
