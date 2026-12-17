import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { read, sourceFiles } from './helpers/sourceGraph';

const codeFiles = sourceFiles.filter((file) => /\.tsx?$/.test(file));

const doing = (pattern: RegExp): string[] =>
  codeFiles.filter((file) => pattern.test(read(file))).toSorted();

const styling = (pattern: RegExp): string[] =>
  sourceFiles
    .filter((file) => file.endsWith('.css') && pattern.test(read(file)))
    .toSorted();

const numbersDeclared = (): ReadonlyMap<string, readonly string[]> => {
  const declared = new Map<string, string[]>();
  for (const file of codeFiles) {
    for (const [, name, value] of read(file).matchAll(
      /^(?:export )?const (\w+) = ([\d_.e-]+);$/gm,
    )) {
      const key = `${name} = ${value}`;
      declared.set(key, [...(declared.get(key) ?? []), file]);
    }
  }
  return new Map([...declared].filter(([, files]) => files.length > 1));
};

suite('Unification', () => {
  test('declares a number once, in the part it belongs to, rather than the same name with the same value in parts that must agree on it, the version of the saved view of each tool being its own', () => {
    assert.deepStrictEqual([...numbersDeclared().keys()].toSorted(), [
      'viewVersion = 1',
    ]);
  });

  test('defines the unit Chromium lays out in, a 64th of a pixel, once, beside the rounding to it, rather than in every part that rounds to it', () => {
    assert.deepStrictEqual(doing(/\blayoutUnits\s*=\s*64\b/), [
      'lib/page/pixelBoxes.ts',
    ]);
    assert.deepStrictEqual(doing(/\*\s*layoutUnits\)\s*\/\s*layoutUnits/), [
      'lib/page/pixelBoxes.ts',
    ]);
  });

  test('splits a text into its characters and its lines with one segmenter each, so every part counts characters alike, the status of the editor having counted them with a segmenter of its own', () => {
    assert.deepStrictEqual(doing(/new Intl\.Segmenter\(/), [
      'lib/page/graphemes.ts',
      'lib/page/lineBreaks.ts',
    ]);
  });

  test('places a text on the cells of its rows, the row of a character, its column, the character under a column, the cells it takes and what a block cursor shows over it, by one module of the cells, which the editor and the canvas both use, the canvas having laid its text out by code of its own and drawn an emoji on one cell', () => {
    assert.deepStrictEqual(
      doing(
        /\bfunction (?:rowHolding|columnIn|charAt|cellsAt|shownUnder|underAt)\b/,
      ),
      ['components/cells/page/textPlaces.ts'],
    );
  });

  test('reads the code and the message of an error in one module, shared by the page and the main process, rather than by a copy of codeOf, isMissing or reasonOf in every part that reads one, of which a dozen were', () => {
    assert.deepStrictEqual(
      doing(
        /'code' in \w+|Reflect\.get\(\w+, 'code'\)|instanceof Error \? \w+\.message : String\(/,
      ),
      ['lib/shared/errors.ts'],
    );
    assert.deepStrictEqual(
      doing(/\b(?:function|const) (?:codeOf|messageOf|isMissing|reasonOf)\b/),
      ['lib/main/missing.ts', 'lib/main/reasons.ts', 'lib/shared/errors.ts'],
    );
  });

  test('writes the byte order marks of the encodings, their bytes and their character, in one module of the encodings, which every part that reads, writes or strips one uses, rather than in the ten copies the editor, the viewer, the canvas and the settings had', () => {
    assert.deepStrictEqual(
      doing(
        /0xef,\s*0xbb|0xff,\s*0xfe\]|0xfe,\s*0xff\]|0xfe_ff|\\uFEFF|\uFEFF/i,
      ),
      ['components/encodings/shared/byteOrderMarks.ts'],
    );
  });

  test('signs a line ending by one function of the cells, and keeps the text of each line ending in one table of the editor, the editor having signed its line endings by a table of its own and its clipboard and its codec each written them out', () => {
    assert.deepStrictEqual(doing(/symbols\.carriageReturn/), [
      'components/cells/page/blankSigns.ts',
      'components/cells/page/textPlaces.ts',
      'components/viewer/page/hex.ts',
    ]);
    assert.deepStrictEqual(doing(/crlf: ['`]\\r/), [
      'tools/editor/shared/textMarks.ts',
    ]);
  });

  test('steps and deletes through a text by characters and by words in one component, which the editor and the canvas both type through, the canvas having stepped by words of its own that left out the accents and stopped at a line break the editor steps over', () => {
    assert.deepStrictEqual(
      doing(
        /\bfunction (?:characterDeleted|groupDeleted|movedSideways|wordStep)\b/,
      ),
      ['components/editing/page/textSteps.ts'],
    );
    assert.deepStrictEqual(doing(/\bclusterBreak\(/), [
      'components/cells/page/textPlaces.ts',
      'components/cells/page/textSelection.ts',
      'components/editing/page/textSteps.ts',
      'lib/page/graphemes.ts',
      'shell/page/textCursor.ts',
    ]);
    assert.deepStrictEqual(doing(/charCategorizer/), []);
    assert.deepStrictEqual(doing(/\bstate\.wordAt\(/), []);
  });

  test('tells a letter, a mark, a digit or an underscore of a word by one class, which the steps, the finds, the occurrences and the diff all take theirs from, and the anchors of a Markdown heading by the class GitHub takes', () => {
    assert.deepStrictEqual(doing(/\\p\{L\}/), [
      'components/diff/page/tokenSteps.ts',
      'lib/shared/textMatches.ts',
      'tools/viewer/page/markdownRender.ts',
    ]);
  });

  test('colors each kind of syntax by one rule of the page, whatever view reads its color, rather than by rules scoped to the diff, Markdown, the editor and the viewer, which left the text of a canvas, read from a row of its own, uncolored', () => {
    assert.deepStrictEqual(styling(/\.syntax-[a-z]+\s*[,{]/), [
      'shell/page/text.css',
    ]);
    assert.deepStrictEqual(styling(/[\w)\]][ \t]+\.syntax-[a-z]+/), []);
  });

  test('tells a color of its own of a canvas, # and three or six hex digits, by one rule, which the prompt, the checks of the main process and the drawing all take, the prompt having taken six digits alone', () => {
    assert.deepStrictEqual(doing(/\[\\da-f\]\{[36]\}/i), [
      'tools/canvas/shared/protocol.ts',
    ]);
  });

  test('rounds the advance and the row of the monospace font to whole device pixels once, for the whole window, rather than in every view, the canvas having measured its text unrounded and so centered a wide character a tenth of a pixel off the viewer', () => {
    assert.deepStrictEqual(styling(/round\(1ch/), ['shell/page/window.css']);
    assert.deepStrictEqual(
      styling(/var\(--monospace-font-size\) \* var\(--monospace-line-height\)/),
      ['shell/page/window.css'],
    );
    const unsnapped = sourceFiles
      .filter((file) => file.endsWith('.css'))
      .flatMap((file) =>
        [...read(file).matchAll(/([^{}]+)\{([^}]*)\}/g)]
          .filter(
            ([, selector = '', body = '']) =>
              /probe/.test(selector) &&
              /font-family: var\(--monospace-font-family\)/.test(body) &&
              !/letter-spacing: calc\(var\(--text-advance\) - 1ch\)/.test(body),
          )
          .map(([, selector = '']) => `${file} ${selector.trim()}`),
      );
    assert.deepStrictEqual(unsnapped, []);
  });

  test('zooms a text by the size of its font alone, the window rounding the advance and the row of a zoomed element by its one rule, declared for any element zoomed so, rather than by an advance or a row of its own, every tool by the one zoom of the library, its keys, its wheel and its control', () => {
    assert.deepStrictEqual(styling(/\[data-font-zoomed\]/), [
      'shell/page/window.css',
    ]);
    assert.deepStrictEqual(doing(/data-font-zoomed/), ['lib/page/zoom.ts']);
    assert.deepStrictEqual(doing(/'Mod\+(?:Plus|Minus|0)'/), [
      'lib/page/zoomKeys.ts',
    ]);
    assert.deepStrictEqual(doing(/'Mod\+Wheel'/), [
      'lib/page/zoomKeys.ts',
      'tools/terminal/page/keymap.ts',
    ]);
    assert.deepStrictEqual(doing(/\bzoom-percent\b/), [
      'lib/page/zoomControl.tsx',
    ]);
  });

  test('takes what is typed and composed through one input session of the editing component, which the editor and the canvas both open their EditContext through, the canvas having given an input method the box of its caret for every character it asked for', () => {
    assert.deepStrictEqual(doing(/\btextContextIn\(/), [
      'components/editing/page/inputSession.ts',
      'lib/page/textContext.ts',
    ]);
    assert.deepStrictEqual(doing(/addEventListener\('textupdate'/), [
      'components/editing/page/inputSession.ts',
    ]);
  });

  test('paints a cursor and starts its blink over once it moves by one mark of the library, which the editor, the canvas, the text boxes and the terminal all draw theirs by, rather than by a copy of that in each', () => {
    assert.deepStrictEqual(doing(/\bpaintCursor\(/), ['lib/page/cursor.ts']);
    assert.deepStrictEqual(doing(/'cursor-blink-again'|=== 'cursor-blink'/), [
      'lib/page/cursor.ts',
    ]);
  });

  test('binds the keys that step through the matches of a search and close it once, for every search of the app, and takes them in a search box by one handler, rather than in a binding and a handler of each tool', () => {
    assert.deepStrictEqual(doing(/strings\.actions\.(?:match|stopFinding)\b/), [
      'lib/page/findKeys.ts',
    ]);
    assert.deepStrictEqual(doing(/keyPressed\(\w+Keymap\.match, event\)/), [
      'components/editing/page/findBar.tsx',
    ]);
  });

  test('seeks the copies of a selection by one rule, its blanks at its ends left out and 200 characters or bytes at most, in the views, the hex, the bytes and the editor alike, rather than by a limit of each and an editor that sought the blanks too', () => {
    assert.deepStrictEqual(
      doing(/\b(?:longestWord|mostSought|mostSelected)\b/),
      [],
    );
    assert.deepStrictEqual(doing(/\blongestCopy = /), [
      'lib/shared/textMatches.ts',
    ]);
  });

  test('reaches from the word or line a double or triple click took to where the pointer is dragged by one rule, which the views, the editor and the canvas all extend a selection by', () => {
    assert.deepStrictEqual(doing(/anchor: grip\.last|grip\.to, Math\.min/), [
      'components/cells/page/textSelection.ts',
    ]);
    assert.deepStrictEqual(doing(/\bgrippedReach\(/), [
      'components/cells/page/cellSelecting.ts',
      'components/editing/page/pointing.ts',
      'tools/canvas/page/boardPointers.ts',
    ]);
  });

  test('counts the columns of a text by one engine of the library, a tab to its stop and a cluster by its width, which the measures of the diff, the breaks and the indent of a wrapped row and the index of the rows of the editor take, rather than counters of their own, the diff having summed a joined emoji by the characters it was joined from and the library a character beyond the first plane as two columns where the cells drew one; only the drawing of the cells and the breaking of a row between words step a tab as they lay out what they step past', () => {
    assert.deepStrictEqual(doing(/\btabStop\(/), [
      'components/cells/page/textCells.ts',
      'lib/page/columns.ts',
      'lib/page/tabStops.ts',
      'lib/page/wordWrap.ts',
    ]);
    assert.deepStrictEqual(
      doing(/\bfunction (?:columnsOf|columnAt|charAtColumn|columnsAlong)\b/),
      ['lib/page/columns.ts'],
    );
  });

  test('starts a new search at the first match at or after where the view is by one rule, which the editor, the viewer, the diff and the terminal all take, the viewer and the diff having started at the first match of all', () => {
    assert.deepStrictEqual(doing(/=== -1 \? 0 : at\b|\?\? found\.at\(0\)/), [
      'lib/shared/textMatches.ts',
    ]);
    assert.deepStrictEqual(doing(/\bfirstNotBefore\(/), [
      'components/diff/page/finding.ts',
      'components/editing/page/find.ts',
      'components/viewer/page/pagedFind.ts',
      'tools/terminal/page/screenFind.ts',
    ]);
  });

  test('follows the pointer over a list that draws the row under it by one helper, which finds that row again once the list scrolls under a pointer at rest, as the two lists of git kept the row they were over before the scroll', () => {
    const keepingHover = doing(/\bhovered\.current = |sight\.point\(/);
    assert.deepStrictEqual(
      keepingHover.filter((file) => !/\bfollowPointer\(/.test(read(file))),
      [],
    );
    assert.ok(keepingHover.length >= 2, JSON.stringify(keepingHover));
  });

  test('tells the size of the two files of a diff in its status in every tool that shows one, the diff tool and the diff of git alike, by the sizes each hands the one diff, so the status of one never says less than the other', () => {
    const diffing = doing(/<SlicedDiff\b/);
    assert.deepStrictEqual(diffing, [
      'tools/diff/page/compareView.tsx',
      'tools/git/page/repositoryColumns.tsx',
    ]);
    assert.deepStrictEqual(
      diffing.filter(
        (file) =>
          !/<SlicedDiff\b(?:(?!\n\s*\/>)[\s\S])*\bsizes=\{/.test(read(file)),
      ),
      [],
    );
  });

  test('draws every part of a status as a Chip by one component, a Chip drawn as a button of its bar at full strength, before the buttons of its bar, in the font of the status, rather than a status drawing its parts as text of its own, which drifted in font, color and spacing from one tool to another', () => {
    assert.deepStrictEqual(doing(/\bnav-button chip\b/), [
      'lib/page/chips.tsx',
    ]);
    assert.deepStrictEqual(styling(/\.chip\b/), ['shell/page/buttons.css']);
  });

  test('reads properties of unknown values through the shared object guards rather than Reflect.get or Object(...), which typed every read as any', () => {
    assert.deepStrictEqual(doing(/\bReflect\.get\b|\bObject\(/), []);
  });

  test('augments global DOM types only in shell/page/bridge.d.ts for window.bridge, never from tools or components', () => {
    assert.deepStrictEqual(doing(/\bdeclare global\b/), [
      'shell/page/bridge.d.ts',
    ]);
  });
});
