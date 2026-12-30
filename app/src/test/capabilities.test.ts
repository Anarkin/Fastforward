import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { reachedFrom, read, sourceFiles } from './helpers/sourceGraph';

const codeFiles = sourceFiles.filter((file) => /\.tsx?$/.test(file));

const holding = (pattern: RegExp): string[] =>
  codeFiles.filter((file) => pattern.test(read(file))).toSorted();

function heldBy(
  pattern: RegExp,
  owners: readonly string[],
  waiting: Readonly<Record<string, string>> = {},
): void {
  const others = holding(pattern).filter((file) => !owners.includes(file));
  assert.deepStrictEqual(
    {
      owners: owners.filter((file) => !holding(pattern).includes(file)),
      others,
    },
    { owners: [], others: Object.keys(waiting).toSorted() },
  );
}

suite('Capabilities', () => {
  test('lets only the cells component touch the GPU, its device, the context of a canvas, its pipelines and its shaders, so a view of the GPU a tool adds draws by the cells rather than by an engine of its own', () => {
    heldBy(
      /navigator\.gpu|requestAdapter\(|getContext\('webgpu'\)|createRenderPipeline\(|createShaderModule\(/,
      [
        'components/cells/page/cellSurface.ts',
        'components/cells/page/gpuDevice.ts',
        'components/cells/page/shapeLayer.ts',
      ],
    );
  });

  test('makes a surface of the GPU only in the cells, the pool of CellView for a text and one held surface for a list or a board, made anew for a new device and its canvas put in its host alike, so a new view takes one of them rather than a surface of its own', () => {
    heldBy(/new CellSurface\(/, [
      'components/cells/page/cellView.ts',
      'components/cells/page/heldSurface.ts',
    ]);
    heldBy(/new HeldSurface\(/, [
      'components/cells/page/listCanvas.ts',
      'tools/canvas/page/surface.ts',
    ]);
  });

  test('draws a glyph only into the atlases of the cells, so text drawn by the GPU is drawn alike everywhere, the icons of a bubble alone drawn by a canvas of the CPU and Paint rasterizing text annotations into edited images', () => {
    heldBy(/\.fillText\(/, [
      'components/cells/page/glyphAtlas.ts',
      'components/cells/page/runAtlas.ts',
      'tools/git/page/bubbleCanvas.ts',
      'tools/paint/page/render.ts',
    ]);
  });

  test('measures text only by the widths of the library and the atlases of the cells, the room of a bubble, the scale of a list and the ascent of a run by one measurer of the library, so every part agrees on how wide a text is, the terminal alone measuring the cell xterm.js lays its grid on and Paint wrapping text annotations on its 2D image canvas', () => {
    heldBy(/\.measureText\(/, [
      'components/cells/page/glyphAtlas.ts',
      'components/cells/page/runAtlas.ts',
      'lib/page/textWidths.ts',
      'tools/paint/page/render.ts',
      'tools/terminal/page/cells.ts',
    ]);
  });

  test('reads the ground a text stands on from the page by one look of the cells, every layer up to the first opaque one blended as the page blends them and the tints of its gradients over them, so every view draws on the color the page shows, rather than by a reading of each view, the canvas having taken the first layer alone over black', () => {
    heldBy(/\.backgroundColor\b/, ['components/cells/page/cellLook.ts']);
  });

  test('glides a list, a column, the viewer and the canvas only through the one glider of the library, so every smooth scroll takes as long, eases alike and is redirected from where it is, the terminal handing its moment to xterm.js, which glides its own screen', () => {
    heldBy(/\browGlide\b(?!')/, [
      'lib/page/glide.ts',
      'tools/terminal/page/view.ts',
    ]);
    heldBy(/\bgliderOf\(/, [
      'components/viewer/page/rowGlide.ts',
      'lib/page/columnScroll.ts',
      'lib/page/rowScroll.ts',
      'tools/canvas/page/panner.ts',
    ]);
  });

  test('marks the track of a scrollbar only through the marks of the library, the matches of a find and its current one worked out once for the editor, the viewer and a Markdown preview, the diff joining its runs of changes by the same joiner, and every mark made of one class and place, so a mark looks and stands alike in every view', () => {
    heldBy(/scrollbar-mark\b(?!s)/, ['lib/page/trackMarks.ts']);
    heldBy(/\btickJoiner\(/, [
      'components/diff/page/changeMarks.ts',
      'lib/page/scrollbarTicks.ts',
    ]);
  });

  test('hides an element the page reads a look from by one maker of probes of the cells, which every list, view and canvas takes its colors, fonts and places from, as the stylesheet styles the classes of the probes, so the theme stays in the stylesheets and the settings, the shell measuring the fonts and the cursor of a text box by boxes of its own outside any view', () => {
    heldBy(/visibility(?: = |: )'hidden'/, [
      'components/cells/page/listLooks.ts',
      'shell/page/textCursor.ts',
      'shell/page/textHeights.ts',
    ]);
  });

  test('saves a file whole only by the saver of the library, through a file beside it flushed to the disk before it takes the place of the old one, which the editor, the canvas, the settings, the state of the app and the places of a PDF write through, rather than by a writer of each', () => {
    heldBy(/\.sync\(\)/, ['lib/main/fileSaving.ts']);
  });

  test('writes a file straight to the disk only where a crash that leaves it half written loses nothing, a copy, a list or a mark made for the moment, a thumbnail of the cache, a script or the defaults the app writes anew, the empty settings it starts from or its log, so a file of the user or the app that must outlive a crash is written by the saver', () => {
    heldBy(
      /\b(?:writeFile|writeFileSync|appendFile|appendFileSync|createWriteStream)\(/,
      [
        'boot/readOnlyFile.ts',
        'boot/shellHost.ts',
        'boot/terminalCommand.ts',
        'components/encodings/main/wholeCopy.ts',
        'lib/main/fileSaving.ts',
        'lib/main/log.ts',
        'tools/commander/main/imageMetadata.ts',
        'tools/commander/main/sevenZipPacking.ts',
        'tools/commander/main/sevenZipReader.ts',
        'tools/commander/main/thumbnailStore.ts',
        'tools/commander/main/windowsFileMetadata.ts',
        'tools/commander/main/workFolders.ts',
        'tools/git/main/viewedFiles.ts',
        'tools/terminal/main/shellIntegration.ts',
      ],
    );
  });

  test('opens a link outside the app only by the open handler of a window, which lets out https and mailto alone, the page asking for it as a Markdown preview, About and the link nodes of a canvas do, and the page of a release the updater names, rather than by a page or a tool of its own', () => {
    heldBy(/\bshell\.openExternal\(/, [
      'boot/browserWindow.ts',
      'boot/main.ts',
    ]);
  });

  test('reaches the web from the main process only for ambient previews (the titles of the link nodes of a canvas and the images of a Markdown preview, each read through the one reach of the library over https alone to addresses of the web, a move at a time, a part of it at most and within a time) and explicit HTTP tool requests sent by boot/httpRequests.ts, beside the files of the app it serves its pages, rather than by a fetch of each part', () => {
    heldBy(/\bnet\.fetch\(/, ['boot/appProtocol.ts']);
    heldBy(/\b(?:net|https?)\.(?:request|get)\(/, [
      'boot/httpRequests.ts',
      'boot/webRequests.ts',
    ]);
    heldBy(/\breachedOnTheWeb\(/, [
      'lib/main/webReach.ts',
      'tools/canvas/main/pageTitles.ts',
      'tools/viewer/main/webImages.ts',
    ]);
    assert.deepStrictEqual(
      codeFiles
        .filter(
          (file) =>
            (file.startsWith('boot/') || file.includes('/main/')) &&
            /(?<![.\w]|async\s+)fetch\(/.test(read(file)),
        )
        .toSorted(),
      [],
    );
  });

  test('counts the cells of a character by the one table of the grapheme add-on of the terminal, which the views read through the cell table of the library and the terminal loads on its page and in its screens of the main process, so a view never counts a character by a table of its own', () => {
    heldBy(/@xterm\/addon-unicode-graphemes/, [
      'lib/page/cellTable.ts',
      'tools/terminal/main/graphemes.ts',
      'tools/terminal/page/view.ts',
    ]);
  });

  test('starts every watch of the file system by the library, a folder or a tree of folders, so every watch takes the same options, none keeping the app from quitting, and each tool keeps only what it does once told of a change or an error', () => {
    heldBy(/\bfs\.watch\(/, ['lib/main/watch.ts']);
  });

  test('tells the tooltip of an element by its attributes alone, which one watcher of the page reads off the element under the pointer, rather than by a listener of each element, so a row of a list costs nothing for its tooltip and what the page did not draw itself, as a Markdown file, has the same tooltip', () => {
    heldBy(
      /import \{[^}]*\btipOf\b[^}]*\} from '[^']*\/tips'|getAttribute\(\s*'data-tip/,
      ['lib/page/tips.ts', 'shell/page/tipWatch.ts'],
    );
  });

  test('draws a glyph on an opaque canvas of the browser filled with the ground the glyph stands on, which the GPU draws, so it has subpixel edges at every scale, as Chromium draws the text of the rest of the app, as a canvas the CPU draws was up to 8 levels off the text of the page', () => {
    assert.deepStrictEqual(
      [
        'components/cells/page/glyphAtlas.ts',
        'components/cells/page/runAtlas.ts',
      ].filter(
        (atlas) =>
          !/getContext\('2d', \{ alpha: false \}\)/.test(read(atlas)) ||
          /willReadFrequently/.test(read(atlas)),
      ),
      [],
    );
  });

  test('asks Chromium for no GPU it does not trust, so the app draws only where Chromium allows WebGPU, which it draws in software nowhere, as it draws WebGL, the tests and the start of the packaged app alone turning it on in software for the machines of CI, which have no GPU', () => {
    heldBy(/unsafe-webgpu|ignore-gpu-blocklist|use-webgpu-adapter/, []);
  });

  test('keeps of CodeMirror its state and none of its view, which is no dependency of the app, as the view kept the text around the screen in elements nothing saw, which the browser styled and laid out again as it scrolled, guessed the height of every line it had not drawn, which the editor patched in its inner state to keep the scrollbar still, and wrapped and placed that hidden text its own way, which every line had to be held to the grid of the cells against', () => {
    assert.doesNotMatch(read('../package.json'), /"@codemirror\/view"/);
    heldBy(/['"]@codemirror\/view['"]/, []);
  });

  test('colors every code view through shiki in the syntax component alone, never by Lezer or CodeMirror grammars or highlighters, so the viewer, the diff, the editor and the canvas highlight alike with the TextMate grammars of VS Code', () => {
    heldBy(/from 'shiki(?:\/[^']+)?'/, [
      'components/syntax/page/cache.ts',
      'components/syntax/page/codeColors.ts',
      'components/syntax/page/editedColors.ts',
      'components/syntax/page/engine.ts',
      'components/syntax/page/grammars.ts',
      'components/syntax/page/sources.ts',
      'lib/page/languages.ts',
    ]);
    assert.doesNotMatch(
      read('../package.json'),
      /"(?:@lezer\/|@codemirror\/lang-|@codemirror\/legacy-modes)/,
    );
    heldBy(/['"](?:@lezer\/|@codemirror\/lang-|@codemirror\/legacy-modes)/, []);
    const allowed = new Set(['indentUnit', 'matchBrackets', 'MatchResult']);
    assert.deepStrictEqual(
      codeFiles.flatMap((file) =>
        [
          ...read(file).matchAll(
            /import\s*\{([^}]+)\}\s*from\s*'@codemirror\/language'/g,
          ),
        ].flatMap(([, names = '']) =>
          names
            .split(',')
            .map((name) => name.replace(/^\s*type\s+/, '').trim())
            .filter((name) => name !== '' && !allowed.has(name))
            .map((name) => `${file}: ${name}`),
        ),
      ),
      [],
    );
    heldBy(/import\s+(?!\{)[^;]+from\s*'@codemirror\/language'/, []);
  });

  test('makes no font of its own, the sign of a character that shows nothing and the signs of whitespace drawn in the monospace font of the settings, rather than by pictures or a font of the app, as two letters of a name drawn in a cell told no one what the character was and a font of the app needed making on every page; the one sheet that declares a font takes it from the fonts installed alone and turns on tabular figures on each digit face of Inter rather than by font-variant-numeric, as a 2D canvas ignores font-variant-numeric and Chromium leaves computed font empty while it is set, which the cursor of a text box reads', () => {
    const declaring = sourceFiles.filter(
      (file) =>
        /\.(?:tsx?|css|html)$/.test(file) &&
        /@font-face|\bnew FontFace\(|\bfonts\.add\(/.test(read(file)),
    );
    assert.deepStrictEqual(declaring, ['shell/page/digits.css']);
    const digits = read('shell/page/digits.css');
    const faces = [...digits.matchAll(/@font-face\s*\{([^}]*)\}/g)].map(
      ([, body = '']) => body,
    );
    assert.ok(faces.length > 0);
    for (const face of faces) {
      const sources = [...face.matchAll(/\bsrc:\s*([^;]*);/g)].map(
        ([, source]) => source,
      );
      assert.ok(sources.length > 0);
      assert.deepStrictEqual(
        sources.filter((source) => !/^local\('[^']+'\)$/.test(source ?? '')),
        [],
      );
    }
    const digitFaces = faces.filter((face) =>
      /unicode-range:\s*U\+0030-0039;/.test(face),
    );
    assert.deepStrictEqual(
      digitFaces
        .map((face) => /font-style:\s*([^;]+);/.exec(face)?.[1]?.trim() ?? '')
        .toSorted(),
      ['italic', 'normal'],
    );
    assert.deepStrictEqual(
      digitFaces.filter(
        (face) => !/font-feature-settings:\s*'tnum';/.test(face),
      ),
      [],
    );
  });

  test('opens windows only in browserWindow, captureHost and sizerHost, each sandboxed with contextIsolation, nodeIntegration off and window-open denied, and isolates display-capture permissions to the capture session partition so main windows stay locked down', () => {
    const windowMakers = [
      'boot/browserWindow.ts',
      'boot/captureHost.ts',
      'boot/sizerHost.ts',
    ];
    heldBy(/\bnew BrowserWindow\(/, windowMakers);
    for (const file of windowMakers) {
      const text = read(file);
      assert.match(text, /\bsandbox:\s*true\b/, file);
      assert.match(text, /\bcontextIsolation:\s*true\b/, file);
      assert.match(text, /\bnodeIntegration:\s*false\b/, file);
      assert.match(text, /\.setWindowOpenHandler\(/, file);
      assert.match(text, /\baction:\s*'deny'/, file);
      assert.doesNotMatch(text, /\baction:\s*['"]allow['"]/, file);
      assert.ok(
        /\bkeepOnAppPage\(/.test(text) ||
          (text.includes("'will-navigate'") &&
            text.includes("'will-redirect'")),
        file,
      );
    }
    assert.match(read('boot/browserWindow.ts'), /\blockDown\(/);
    heldBy(/fromPartition\(/, ['boot/captureHost.ts', 'boot/sizerHost.ts']);
    heldBy(/setDisplayMediaRequestHandler\(/, ['boot/captureHost.ts']);
    heldBy(/setPermission(?:Request|Check)Handler\(/, [
      'boot/captureHost.ts',
      'boot/lockDown.ts',
      'boot/sizerHost.ts',
    ]);
    heldBy(/\bwindow\.open\(/, ['tools/canvas/page/links.ts']);
  });

  test('embeds no iframe anywhere in the pages of the app, running PDF.js directly in the page over a custom range transport instead', () => {
    heldBy(/<iframe\b|createElement\(\s*['"]iframe['"]/i, []);
    assert.deepStrictEqual(
      sourceFiles.filter(
        (file) => file.endsWith('.html') && /<iframe\b/i.test(read(file)),
      ),
      [],
    );
  });

  test('runs Windows message loops, COM/OLE initialization, global hotkeys and shell menus only on dedicated worker threads unreachable from main and invokes window moves, synthetic input and Windows directory reads asynchronously off the main thread, because main-thread koffi runs on its own stack where V8 aborts on any JS exception', () => {
    const workerOnlyNative = [
      'boot/hotkeyWorker.ts',
      'tools/commander/main/shellMenuWorker.ts',
      'tools/commander/main/windowsCloudFilesIn.ts',
      'tools/commander/main/windowsComIn.ts',
      'tools/commander/main/windowsShellMenu.ts',
      'tools/sizer/main/windowsWorker.ts',
    ];
    heldBy(
      /\b(?:CoInitialize(?:Ex)?|OleInitialize|GetMessageW|PeekMessageW|DispatchMessageW|RegisterHotKey|TrackPopupMenuEx)\b/,
      workerOnlyNative,
    );
    heldBy(/\bNtQueryDirectoryFile\b/, [
      'tools/commander/main/windowsDirectory.ts',
    ]);
    const workerDirectoryReaders = [
      'tools/commander/main/searchReaders.ts',
      'tools/commander/main/sizeReaders.ts',
    ];
    heldBy(/\bqueryDirectorySignature\b/, [
      ...workerDirectoryReaders,
      'tools/commander/main/windowsDirectory.ts',
      'tools/commander/main/windowsFileSystem.ts',
    ]);
    const mainThread = reachedFrom(['boot/main.ts']);
    assert.deepStrictEqual(
      [...workerOnlyNative, ...workerDirectoryReaders].filter((file) =>
        mainThread.has(file),
      ),
      [],
    );
    heldBy(/\bSetWindowPos\(/, [
      'boot/windowsPixels.ts',
      'tools/sizer/main/windowsWorker.ts',
    ]);
    heldBy(/\bSendInput\(/, ['tools/awake/main/windows.ts']);
    heldBy(/\bCGEventPost\(/, ['tools/awake/main/mac.ts']);
    const asyncMainCalls = [
      ['boot/windowsPixels.ts', 'setWindowPos'],
      ['tools/awake/main/windows.ts', 'sendInput'],
      ['tools/awake/main/mac.ts', 'postEvent'],
      ['tools/commander/main/windowsFileSystem.ts', 'queryDirectory'],
    ] as const;
    for (const [file, binding] of asyncMainCalls) {
      const text = read(file);
      assert.match(text, new RegExp(`\\bcalled\\(\\s*${binding}\\b`), file);
      assert.doesNotMatch(
        text,
        new RegExp(`(?<!\\.)\\b${binding}\\s*\\(`),
        file,
      );
    }
  });

  test('reads pixels back with getImageData in Paint only from an offscreen scratch or export canvas in render.ts, never from the live stage canvas, as repeated readbacks move a Chromium canvas off the GPU and alter its stroke antialiasing', () => {
    heldBy(/\.getImageData\(/, [
      'components/cells/page/listLooks.ts',
      'tools/commander/page/imageResizeCore.ts',
      'tools/paint/page/render.ts',
    ]);
    assert.match(
      read('tools/paint/page/render.ts'),
      /getContext\('2d',\s*\{\s*willReadFrequently:\s*true\s*\}\)/,
    );
  });
});
