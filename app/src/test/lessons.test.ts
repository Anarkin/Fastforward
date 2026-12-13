import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';

const sources = path.join(__dirname, '..');

function filesIn(folder: string): string[] {
  return fs
    .readdirSync(path.join(sources, folder), {
      recursive: true,
      encoding: 'utf8',
    })
    .filter((file) => /\.tsx?$/.test(file))
    .map((file) => path.join(folder, file).split(path.sep).join('/'))
    .filter((file) => file !== 'test/lessons.test.ts')
    .toSorted();
}

const textOf = (file: string) =>
  fs.readFileSync(path.join(sources, file), 'utf8');

const filesWith = (folder: string, pattern: RegExp) =>
  filesIn(folder).filter((file) => pattern.test(textOf(file)));

const stylesIn = (folder: string) =>
  fs
    .readdirSync(path.join(sources, folder), {
      recursive: true,
      encoding: 'utf8',
    })
    .filter((file) => file.endsWith('.css'))
    .map((file) => path.join(folder, file).split(path.sep).join('/'))
    .toSorted();

const themedKeysOf = (value: unknown): string[] =>
  typeof value === 'object' && value !== null
    ? Object.values(value).flatMap((theme: unknown) =>
        typeof theme === 'object' && theme !== null ? Object.keys(theme) : [],
      )
    : [];

const stylesWith = (folder: string, pattern: RegExp) =>
  stylesIn(folder).filter((file) => pattern.test(textOf(file)));

function roundsByItself(css: string): string[] {
  const rounded =
    /(?:border(?:-[a-z]+)*-radius|--scrollbar-round-(?:start|end)|--corner-round)\s*:\s*([^;}]+)/g;
  const allowed =
    /var\(--radius\)|-\s*var\(--bar-space\)|var\(--(?:scrollbar-round-(?:start|end)|corner-round|column-line|popup-line), 0px\)|\binherit\b|50%|\b0(?:px)?\b|\b(?:max|calc)\b|[\s(),-]/g;
  return Array.from(css.matchAll(rounded), ([, value]) => value ?? '').filter(
    (value) => value.replaceAll(allowed, '') !== '',
  );
}

const timesIn = (folder: string, pattern: RegExp) =>
  filesIn(folder).reduce(
    (count, file) => count + (textOf(file).match(pattern)?.length ?? 0),
    0,
  );

const fixedSleeps = 26;

const geometry =
  /getBoundingClientRect|offset(?:Width|Height|Top|Left)|client(?:Width|Height)|scroll(?:Width|Height|Top|Left)/;

const tolerant = /\b(?:withinHalfDevicePixel|menuFit|nextLift)\(/;

function measuresIntoItsOwnState(text: string): number[] {
  const lines: number[] = [];
  for (const effect of text.matchAll(/\buse(?:Layout)?Effect\(/g)) {
    const arrow = text.indexOf('=>', effect.index);
    const open = text.indexOf('{', effect.index);
    if (text.slice(arrow + 2, open).trim() !== '') {
      continue;
    }
    let depth = 0;
    let end = open;
    for (; end < text.length; end++) {
      if (text[end] === '{') {
        depth++;
      } else if (text[end] === '}' && --depth === 0) {
        break;
      }
    }
    const body = text.slice(open, end);
    const listed = /^\}\s*,\s*\[([^\]]*)\]/.exec(text.slice(end))?.[1];
    const deps = (listed ?? '')
      .split(',')
      .map((name) => name.trim().split(/[.?]/)[0] ?? '');
    const stores = Array.from(
      body.matchAll(/\bset([A-Z]\w*)\(/g),
      ([, name = '']) => `${name.charAt(0).toLowerCase()}${name.slice(1)}`,
    );
    const again =
      listed === undefined
        ? stores.length > 0
        : stores.some((name) => deps.includes(name));
    if (geometry.test(body) && again && !tolerant.test(body)) {
      lines.push(
        text.slice(0, effect.index).split(String.fromCharCode(10)).length,
      );
    }
  }
  return lines;
}

function titlesAnElement(text: string): boolean {
  for (const opened of text.matchAll(/<[a-z][a-z0-9]*(?=[\s/>])/g)) {
    let depth = 0;
    for (let at = opened.index + opened[0].length; at < text.length; at++) {
      const char = text[at];
      if (char === '{') {
        depth++;
      } else if (char === '}') {
        depth--;
      } else if (depth === 0 && char === '>') {
        break;
      } else if (
        depth === 0 &&
        /\s/.test(text[at - 1] ?? '') &&
        text.startsWith('title=', at)
      ) {
        return true;
      }
    }
  }
  return false;
}

function closingParen(text: string, open: number): number {
  let depth = 0;
  for (let at = open; at < text.length; at++) {
    if (text[at] === '(') {
      depth++;
    } else if (text[at] === ')' && --depth === 0) {
      return at;
    }
  }
  return text.length;
}

const fsStat = String.raw`\b(?:fs(?:\s*\.\s*promises)?|fsPromises|nodeFs(?:\s*\.\s*promises)?)\s*\.\s*(?:l|f)?stat(?:Sync)?`;

const nonInoMember =
  /^\s*\??\.\s*(?:isSymbolicLink|isDirectory|isFile|isBlockDevice|isCharacterDevice|isFIFO|isSocket|mode|size|nlink|uid|gid|rdev|blksize|blocks|(?:m|a|c|birth)time(?:Ms|Ns)?)\b/;

function floatInodeUses(text: string): string[] {
  const readsIno =
    /\.ino\b|\[['"]ino['"]\]|\bino\??\s*:\s*number\b|\{[^{}]*\bino\b(?:\s*[,}=]|\s*:\s*[A-Za-z_$])/;
  if (!readsIno.test(text)) {
    return [];
  }
  const found: string[] = [];
  if (/\bino\??\s*:\s*number\b/.test(text)) {
    found.push('ino: number');
  }
  if (/(?<![A-Za-z])Stats\b/.test(text)) {
    found.push('Stats');
  }
  const bareStat = new RegExp(
    String.raw`(?<!\btypeof\s+)${fsStat}\b(?!\s*(?:\(|\.\s*bind\b))`,
  );
  if (bareStat.test(text)) {
    found.push('bare stat reference');
  }
  const statCalls = new RegExp(
    String.raw`(?:${fsStat}|\b(?:l|f)?statSync)\s*\(`,
    'g',
  );
  for (const call of text.matchAll(statCalls)) {
    const open = call.index + call[0].length - 1;
    const close = closingParen(text, open);
    const args = text.slice(open + 1, close);
    if (/\bbigint\s*:\s*true\b/.test(args)) {
      continue;
    }
    let after = text.slice(close + 1);
    const caught = /^\s*\.\s*catch\s*\(/.exec(after);
    if (caught) {
      const catchClose = closingParen(after, caught[0].length - 1);
      after = after.slice(catchClose + 1);
    }
    if (/(?<![A-Za-z0-9_$])\(\s*await\s+$/.test(text.slice(0, call.index))) {
      after = after.replace(/^\s*\)/, '');
    }
    if (!nonInoMember.test(after)) {
      found.push(text.slice(call.index, close + 1).replace(/\s+/g, ' '));
    }
  }
  return found;
}

suite('Lessons from past mistakes', () => {
  test('waits for a page to load again in no end-to-end test, as the app loads its pages again only for settings other than those it has and a save of its own under way replaces the settings a test wrote, so a test waited 30 seconds for a page that loaded no more; writeSettings writes them until the page shows them', () => {
    assert.deepStrictEqual(
      filesWith('test/e2e', /waitForEvent\(\s*['"]load['"]/),
      [],
    );
  });

  test('writes the settings of an app that runs by writeWhole or writeSettings alone, which rename a whole file in, never by emptying the file first, which writeFileSync does, as the app read it empty or half written and loaded its pages again at a moment the test did not expect; a write the launch of the app follows empties no file the app watches', () => {
    const settingsPath = String.raw`path\.join\([^)]*'settings\.user\.json'\s*\)`;
    const launchedAfter =
      /^(?:(?!\bpage\b|firstWindow)[\s\S])*?(?:launchApp\(|return\s*\{?\s*profile\b)/;
    assert.deepStrictEqual(
      filesIn('test/e2e').flatMap((file) => {
        const text = textOf(file);
        const names = Array.from(
          text.matchAll(
            new RegExp(String.raw`\b(\w+)\s*=\s*${settingsPath}`, 'g'),
          ),
          ([, name = '']) => name,
        );
        const emptied = new RegExp(
          String.raw`\b(?:writeFileSync|writeFile|writeWhenFree)\(\s*(?:${[settingsPath, ...names.map((name) => String.raw`${name}\b`)].join('|')})`,
          'g',
        );
        return Array.from(text.matchAll(emptied), (write) => write.index)
          .filter((at) => !launchedAfter.test(text.slice(at)))
          .map(
            (at) =>
              `${file}:${text.slice(0, at).split(String.fromCharCode(10)).length}`,
          );
      }),
      [],
    );
  });

  test('compares what an effect measures with what it stored within half a device pixel, through menuFit, nextLift or withinHalfDevicePixel, where the effect runs again once that changes or after every render, as the browser lays out in 64ths of a device pixel, so at 125% a menu moved into the window measured 0.00006 pixels past its edge at every pass and moving it by that again and again crashed the page; the slot a tab visits is a whole index, and what a diff reveals is only cleared', () => {
    assert.deepStrictEqual(
      ['lib', 'shell', 'tools', 'components'].flatMap((folder) =>
        filesIn(folder).filter(
          (file) => measuresIntoItsOwnState(textOf(file)).length > 0,
        ),
      ),
      ['shell/page/tabVisit.ts', 'components/diff/page/jumps.ts'],
    );
  });

  test('moves and sizes a window in windowPixels alone, which keeps its size to the device pixel on Windows, as Electron rounded the size up at each move or resize on a screen scaled by a fraction, growing a window dragged by its only tab at every step and making a tab torn off a pixel larger than the window it left', () => {
    assert.deepStrictEqual(
      ['boot', 'shell', 'lib', 'tools', 'components'].flatMap((folder) =>
        filesWith(
          folder,
          /\.(?:setPosition|setSize|setBounds|setContentBounds|setContentSize)\(/,
        ),
      ),
      ['boot/windowPixels.ts'],
    );
  });

  test('measures where an element stands and how big it is by its box, never by offsetTop, offsetLeft, offsetWidth or offsetHeight, which round to whole CSS pixels, as the shortcuts brought a group clicked to its rounded place, 0.57 pixels short of where it stood at 175%, and their rows snapped a group up; the tabs alone measure where a tab is laid out apart from where it slides, to the whole pixel, so a tab drawn a hair aside is not taken for one moved', () => {
    assert.deepStrictEqual(
      ['boot', 'shell', 'lib', 'tools', 'components'].flatMap((folder) =>
        filesWith(folder, /\.offset(?:Top|Left|Width|Height)\b/),
      ),
      ['shell/page/tabStrip.ts', 'shell/page/tabVisit.ts'],
    );
  });

  test('reads a line height through lineHeightOf alone, which puts it back on the whole device pixels the stylesheet puts every row on, as the style gives it to six digits, 25.3333 rather than 25.33333 at 150%, and each row the diff and the editor placed by it drifted; the text boxes alone measure theirs, the line height of their font, which stands on no device pixel', () => {
    assert.deepStrictEqual(
      ['boot', 'shell', 'lib', 'tools', 'components'].flatMap((folder) =>
        filesWith(folder, /parseFloat\([^;]*\.lineHeight\b/),
      ),
      ['shell/page/textCursor.ts', 'lib/page/lineHeight.ts'],
    );
  });

  test('starts the app of an end-to-end test at a scale by the scale of launchApp alone, which a test asking for one passes rather than the variable of the scale, as each file named the switch of Chromium itself after the one the variable gave and only the order of the two picked the scale', () => {
    assert.deepStrictEqual(filesWith('test/e2e', /force-device-scale-factor/), [
      'test/e2e/appLaunch.ts',
    ]);
  });

  test('starts the app of an end-to-end test in launchApp alone, which keeps the pointer of the machine out of its windows, as a move of the real pointer took the pointer capture and dropped the tab a test dragged', () => {
    assert.deepStrictEqual(filesWith('test/e2e', /\b_electron\b/), [
      'test/e2e/appLaunch.ts',
    ]);
  });

  test('acts on the window of a page by app.browserWindow, never by its place among BrowserWindow.getAllWindows, which lists the newest first, the hidden spare a tab torn off is moved into, so a test that minimized and restored the first window to lose the device of its page while it was down did so to the spare, never minimizing the window of the page and showing the empty spare over it', () => {
    assert.deepStrictEqual(
      filesWith('test', /getAllWindows\(\)\s*(?:\[|\.at\()/),
      [],
    );
  });

  test('reads the pixels of a screenshot in the test by screenshotPixels, never by nativeImage in the main process of the app, which app.evaluate hands the screenshot to through the inspector of the Node that Electron 45 bundles, and that inspector takes a frame it is sent for whole while its last ten bytes are still to come and reads past its end, which ended the app with SIGILL or SIGSEGV in one of forty runs of the viewer drawn as cells, a screenshot of a megabyte going to it at each look', () => {
    assert.deepStrictEqual(
      filesWith('test', /\bnativeImage\.createFromBuffer\b/),
      [],
    );
  });

  test('sets each condition a test depends on everywhere the app reads it, as a page follows its driver and not only its settings', () => {
    assert.deepStrictEqual(
      filesIn('test/e2e').flatMap((file) => {
        const text = textOf(file);
        return Array.from(
          text.matchAll(/\btheme:\s*['"](light|dark)['"]/g),
          ([, theme = '']) => theme,
        )
          .filter((theme) => !text.includes(`colorScheme: '${theme}'`))
          .map((theme) => `${file} ${theme}`);
      }),
      [],
    );
  });

  test('closes the app of an end-to-end test in closeOrKill alone, which answers the app that asks before it quits, as a test closing an app with a terminal tab or an unsaved file waited ten seconds and then stopped it', () => {
    assert.deepStrictEqual(
      filesWith('test', /\b(?:app|launched|electronApp)\.close\(\)/),
      ['test/e2e/appLaunch.ts'],
    );
  });

  test('stops a process by its id on Windows in stopTree alone, which holds the process open meanwhile, as taskkill stopped the process Windows gave the id of one ended by itself to, the next git of the app', () => {
    assert.deepStrictEqual(
      [
        ...filesWith('tools', /taskkill/i),
        ...filesWith('lib', /taskkill/i),
        ...filesWith('boot', /taskkill/i),
        ...filesWith('shell', /taskkill/i),
        ...filesWith('components', /taskkill/i),
      ],
      ['lib/main/processTree.ts'],
    );
  });

  test('sleeps for a time of its own choosing in no more places of the end-to-end tests than before, a helper that sleeps for the time it is given counted at each time it is given, as a time long enough here was too short on a slower machine of CI and a wait for what the page shows needs none; lower the count as a sleep goes', () => {
    const helpers = [
      ...new Set(
        filesIn('test/e2e').flatMap((file) =>
          [
            ...textOf(file).matchAll(
              /\bconst\s+(\w+)\s*=\s*\(\s*\w+(?::\s*number)?\s*\)\s*=>\s*new Promise\(\s*\(?\s*resolve\s*\)?\s*=>\s*setTimeout\(\s*resolve,\s*\w+\s*\)\s*\)/g,
            ),
          ].map(([, name = '']) => name),
        ),
      ),
    ];
    assert.strictEqual(
      timesIn(
        'test/e2e',
        /waitForTimeout\(|setTimeout\(\s*resolve,\s*[\d_]+\s*\)/g,
      ) +
        helpers.reduce(
          (sleeps, name) =>
            sleeps +
            timesIn(
              'test/e2e',
              new RegExp(String.raw`\b${name}\(\s*[\d_]+\s*\)`, 'g'),
            ),
          0,
        ),
      fixedSleeps,
    );
  });

  test('measures text with the one range of the page, scratchRange, never with a range made for a measure, as every range made stays tied to the page until it is collected and is moved along at each change of the page, the editor making one a line at each redraw until dropping the lines of a scroll took 40 ms of a step under its scrollbar', () => {
    assert.deepStrictEqual(
      ['tools', 'lib', 'components', 'shell', 'boot'].flatMap((folder) =>
        filesWith(folder, /\bcreateRange\(/),
      ),
      ['lib/page/scratchRange.ts'],
    );
  });

  test('says what a control does, and shows text cut short, in the tooltip of the app, by tip or labelTip, never in the title of an element, as the tooltip of the browser took no path, no key and no setting, looked another way at each scale and would come back with every element that kept its title', () => {
    assert.deepStrictEqual(
      [
        titlesAnElement('<span className="a" title={said}>'),
        titlesAnElement('<svg>\n  <title>said</title>'),
        titlesAnElement('<Menu title={said} />'),
        titlesAnElement(
          '<span {...tip(said)} onClick={() => <b title="x" />}>',
        ),
        titlesAnElement('const kept = useRef<string>(title);'),
      ],
      [true, false, false, true, false],
    );
    const pages = ['tools', 'lib', 'components', 'shell'];
    assert.deepStrictEqual(
      pages.flatMap((folder) =>
        filesIn(folder).filter((file) => titlesAnElement(textOf(file))),
      ),
      [],
    );
    assert.deepStrictEqual(
      pages.flatMap((folder) =>
        filesWith(folder, /<title>|setAttribute\(\s*['"]title['"]/),
      ),
      [],
    );
  });

  test('spaces the buttons of a header by the Toolbar they stand in, never by a spacer or a style of the header: the Toolbar alone writes its class, the start and the actions of a header are Toolbars, no stylesheet but that of the buttons styles a toolbar, and every tab says its buttons stand below its blocks, above their status, every tool with columns in its markup, the commander, the terminal and the canvas with a bar of no buttons yet, and git by the class of its columns, as every header had spacers and paddings of its own until its buttons stood apart by different amounts, closer to one edge than another, and moved as a search opened', () => {
    const pages = ['tools', 'lib', 'components', 'shell'];
    assert.deepStrictEqual(
      pages.flatMap((folder) => filesWith(folder, /["'`\s]toolbar["'`\s$]/)),
      ['lib/page/toolbar.tsx'],
    );
    const ends =
      /<([A-Za-z]\w*)\s+className=\{?["`][^"`]*\bcolumn-(?:start|actions)\b/g;
    const found = pages.flatMap((folder) =>
      filesIn(folder).flatMap((file) =>
        Array.from(textOf(file).matchAll(ends), ([, tag]) => tag),
      ),
    );
    assert.deepStrictEqual([...new Set(found)], ['Toolbar']);
    assert.strictEqual(
      found.length,
      pages.reduce(
        (count, folder) =>
          count + timesIn(folder, /\bcolumn-(?:start|actions)\b/g),
        0,
      ),
    );
    assert.deepStrictEqual(
      pages.flatMap((folder) => stylesWith(folder, /\.toolbar\b/)),
      ['shell/page/buttons.css'],
    );
    const blocks = /className="columns([^"]*)"/g;
    const tools = pages.flatMap((folder) =>
      filesIn(folder).flatMap((file) =>
        Array.from(textOf(file).matchAll(blocks), ([, classes]) => ({
          file,
          below: /\bbars-below\b/.test(classes ?? ''),
        })),
      ),
    );
    assert.deepStrictEqual(
      tools.filter((tool) => tool.below).map((tool) => tool.file),
      [
        'tools/canvas/page/tool.tsx',
        'tools/commander/page/tool.tsx',
        'tools/diff/page/compareView.tsx',
        'tools/diff/page/tool.tsx',
        'tools/editor/page/tool.tsx',
        'tools/http/page/tool.tsx',
        'tools/paint/page/tool.tsx',
        'tools/settings/page/tool.tsx',
        'tools/terminal/page/tool.tsx',
        'tools/viewer/page/tool.tsx',
      ],
    );
  });

  test('rounds every corner by the one radius of the app: a stylesheet gives a corner the radius, none, the half that makes a dot, or what its element inherits, and the corner of a scrollbar what comes of the radius, as cards, tabs, buttons, fields and marks each had a radius of their own, eleven in all, none of which followed another', () => {
    assert.deepStrictEqual(
      [
        'border-radius: var(--radius);',
        'border-radius: 0 var(--radius) var(--radius) 0;',
        'border-radius: 50%;',
        'border-top-left-radius: inherit;',
        '--corner-round: max(0px, var(--radius) - var(--column-line, 0px));',
        'border-radius: 0 var(--scrollbar-round-start, 0px) 0 0;',
        'border-radius: 4px;',
        'border-radius: calc(var(--button-size) / 2);',
        '--scrollbar-round-end: 6px;',
        'border-radius: var(--card-radius);',
      ].map((rule) => roundsByItself(rule).length),
      [0, 0, 0, 0, 0, 0, 1, 1, 1, 1],
    );
    const pages = ['tools', 'lib', 'components', 'shell'];
    assert.deepStrictEqual(
      pages.flatMap((folder) =>
        stylesIn(folder).flatMap((file) =>
          roundsByItself(textOf(file)).map((value) => `${file}: ${value}`),
        ),
      ),
      [],
    );
    assert.deepStrictEqual(
      pages.flatMap((folder) => stylesWith(folder, /--radius\s*:/)),
      ['shell/page/window.css'],
    );
  });

  test('hides the Dock in every workflow that runs the tests on macOS, as it grew and shrank as their apps started and the room it left a window on the low screen of those machines went from 674 pixels to 675 and 677 within a run, each window as tall as the room at its start, so a tab moved to a window of its own drew a row more than it left and a menu 70% of the window tall stood on a half pixel', () => {
    const workflows = path.join(sources, '..', '..', '.github', 'workflows');
    const hidesTheDock =
      /if: runner\.os == 'macOS'\s+run: \|\s+defaults write com\.apple\.dock autohide -bool true\s+killall Dock\s/;
    assert.deepStrictEqual(
      fs
        .readdirSync(workflows)
        .filter((file) => {
          const text = fs.readFileSync(path.join(workflows, file), 'utf8');
          return (
            /macos/.test(text) &&
            /npm test|vitest run/.test(text) &&
            !hidesTheDock.test(text)
          );
        })
        .toSorted(),
      [],
    );
  });

  test('stops the Storage Service of Windows in every job that runs the tests on Windows, by one script that waits out a start or stop under way before stopping it, as its burst of disk work 6 to 10 minutes into a job stalled the disk of the machine, a quit taking 7 s to save and a git fixture 37 s to build, and a machine that was still starting it refused to stop it', () => {
    const workflows = path.join(sources, '..', '..', '.github', 'workflows');
    const stopsTheStorageService =
      /if: runner\.os == 'Windows'\s+shell: pwsh\s+run: \.\/scripts\/stopStorageService\.ps1\n/;
    const scalesStopsIt =
      /shell: pwsh\s+run: \.\/scripts\/stopStorageService\.ps1\n/;
    const script = fs.readFileSync(
      path.join(sources, '..', 'scripts', 'stopStorageService.ps1'),
      'utf8',
    );
    assert.match(
      script,
      /Set-Service StorSvc -StartupType Disabled[\s\S]*Pending[\s\S]*Stop-Service StorSvc -Force/,
    );
    const jobsOf = (file: string) =>
      fs
        .readFileSync(path.join(workflows, file), 'utf8')
        .split(/^jobs:$/m)[1]
        .split(/^ {2}(?=[\w-]+:$)/m)
        .filter((job) => job.trim() !== '');
    const onWindows = fs.readdirSync(workflows).flatMap((file) =>
      jobsOf(file)
        .filter((job) => job.includes('Add-MpPreference'))
        .map((job) => ({ name: `${file} ${job.split(':')[0]}`, job })),
    );
    assert.deepStrictEqual(onWindows.map(({ name }) => name).toSorted(), [
      'ci.yml playground',
      'ci.yml test',
      'scales.yml scales',
      'stress.yml stress',
    ]);
    assert.deepStrictEqual(
      onWindows
        .filter(
          ({ name, job }) =>
            !(
              name.startsWith('scales.yml')
                ? scalesStopsIt
                : stopsTheStorageService
            ).test(job),
        )
        .map(({ name }) => name),
      [],
    );
  });

  test('downloads Electron in a step of its own before any test of a job runs, as Electron downloads itself only once it is first loaded, and two workers of a Windows machine of CI that loaded it at once each downloaded it, one crashing in the client of Node as the other wrote it, failing a unit test', () => {
    const workflows = path.join(sources, '..', '..', '.github', 'workflows');
    const testing = /npm test|npm run test:|vitest run/;
    const jobsOf = (file: string) =>
      fs
        .readFileSync(path.join(workflows, file), 'utf8')
        .split(/^jobs:$/m)[1]
        .split(/^ {2}(?=[\w-]+:$)/m)
        .filter((job) => job.trim() !== '');
    const tests = fs.readdirSync(workflows).flatMap((file) =>
      jobsOf(file)
        .filter((job) => testing.test(job))
        .map((job) => ({ name: `${file} ${job.split(':')[0]}`, job })),
    );
    assert.deepStrictEqual(tests.map(({ name }) => name).toSorted(), [
      'ci.yml playground',
      'ci.yml test',
      'scales.yml scales',
      'stress.yml stress',
    ]);
    assert.deepStrictEqual(
      tests
        .filter(
          ({ job }) =>
            !/- run: npm ci\n\s+- run: npx --no install-electron\n/.test(job),
        )
        .map(({ name }) => name),
      [],
    );
  });

  test('keeps the packages of 7-Zip and ExifTool the build fetches in the cache of every job of a workflow that builds, by the script that pins them, as GitHub refused a macOS machine of CI their download five times over 40 seconds with 403, failing its job before any test ran', () => {
    const workflows = path.join(sources, '..', '..', '.github', 'workflows');
    const archives = [
      /uses: actions\/cache@[0-9a-f]{40} # v[\d.]+\s+with:\s+path: app\/build\/7zip\/archives\s+key: 7zip-\$\{\{ runner\.os \}\}-\$\{\{ runner\.arch \}\}-\$\{\{ hashFiles\('app\/scripts\/sevenZip\.mts'\) \}\}\n/,
      /uses: actions\/cache@[0-9a-f]{40} # v[\d.]+\s+with:\s+path: app\/build\/exiftool\/archives\s+key: exiftool-\$\{\{ runner\.os \}\}-\$\{\{ runner\.arch \}\}-\$\{\{ hashFiles\('app\/scripts\/exifTool\.mts'\) \}\}\n/,
    ];
    const builds = /npm test|npm run build|npm run dist|scripts\/esbuild\.mts/;
    const jobsOf = (file: string) =>
      fs
        .readFileSync(path.join(workflows, file), 'utf8')
        .split(/^jobs:$/m)[1]
        .split(/^ {2}(?=[\w-]+:$)/m)
        .filter((job) => job.trim() !== '');
    const building = fs.readdirSync(workflows).flatMap((file) =>
      jobsOf(file)
        .filter((job) => builds.test(job))
        .map((job) => ({ name: `${file} ${job.split(':')[0]}`, job })),
    );
    assert.deepStrictEqual(building.map(({ name }) => name).toSorted(), [
      'ci.yml package',
      'ci.yml test',
      'release.yml build',
      'scales.yml scales',
      'stress.yml stress',
    ]);
    for (const pattern of archives) {
      assert.deepStrictEqual(
        building
          .filter(({ job }) => !pattern.test(job))
          .map(({ name }) => name),
        [],
      );
    }
  });

  test('loads the Oniguruma engine of the colors from onig.wasm, a file of its own the build copies beside the page, rather than from shiki/wasm, which bundles it as a script of base64 that Windows Defender took for an obfuscated trojan and deleted, leaving no code colored', () => {
    assert.deepStrictEqual(
      ['boot', 'components', 'lib', 'shell', 'tools'].flatMap((folder) =>
        filesWith(folder, /['"]shiki\/wasm['"]|wasm-inlined/),
      ),
      [],
    );
    assert.match(
      fs.readFileSync(
        path.join(sources, '..', 'scripts', 'esbuild.mts'),
        'utf8',
      ),
      /onig\.wasm/,
    );
  });

  test('tells in a unit test whether Mod is Ctrl or Cmd by the platform the keymap reads keys for, usesMacKeys or setKeyPlatform, never by the platform the tests run on, as a test of a click with Mod pressed Cmd on the macOS machines of CI, where the keymap, told no platform, took Ctrl', () => {
    assert.deepStrictEqual(
      filesWith('test/src', /process\.platform/).filter((file) =>
        /\b(?:metaKey|ctrlKey)\b/.test(textOf(file)),
      ),
      [],
    );
  });

  test('styles no class the app never names, as the rows of the commits, the files and the commander moved onto a canvas and left rules for elements no longer drawn, which no check of the code finds; a class the app builds from a name, as tool-git or syntax-keyword, is named by its stem before the name, and one a library makes, as PDF.js and xterm.js do, is named in its rule alone', () => {
    const folders = ['boot', 'components', 'lib', 'shell', 'tools'];
    const fromLibraries = new Set(['textLayer', 'xterm-scrollable-element']);
    const named = [
      ...folders.flatMap((folder) => filesIn(folder)).map(textOf),
      textOf('shell/page/index.html'),
      textOf('tools/capture/page/overlay.html'),
    ].join('\n');
    const said = (name: string) =>
      new RegExp(String.raw`(?<![\w-])${name}(?![\w-])`).test(named) ||
      (name.includes('-') &&
        named.includes(`${name.slice(0, name.lastIndexOf('-') + 1)}\${`));
    const styled = folders.flatMap((folder) =>
      stylesIn(folder).flatMap((file) =>
        [
          ...textOf(file)
            .replaceAll(/\/\*[\s\S]*?\*\//g, '')
            .replaceAll(/url\([^)]*\)/g, '')
            .matchAll(/\.(-?[a-zA-Z_][\w-]*)/g),
        ].map(([, name]) => ({ file, name: name ?? '' })),
      ),
    );
    assert.deepStrictEqual(
      [
        ...new Set(
          styled
            .filter(({ name }) => !fromLibraries.has(name) && !said(name))
            .map(({ file, name }) => `${file} .${name}`),
        ),
      ],
      [],
    );
  });

  test('uses no variable in a stylesheet that nothing sets, unless it names one to fall back on, as the unsaved mark of the editor took the color of its parent from a --foreground the theme never wrote; the theme writes --color- and the name of each color of the settings, of a tool after its name too, and the icons --name-icon and --hidden-name-icon', () => {
    const folders = ['boot', 'components', 'lib', 'shell', 'tools'];
    const defaults: unknown = JSON.parse(textOf('shell/main/settings.json'));
    const settings = Object(defaults);
    const themed = [
      ...themedKeysOf(settings.colors).map((name) => `color-${name}`),
      ...Object.entries(Object(settings.tools)).flatMap(([tool, value]) =>
        themedKeysOf(Object(value).colors).map(
          (name) => `color-${tool}-${name}`,
        ),
      ),
    ];
    const icons = [
      ...textOf('shell/page/genericIcons.ts').matchAll(/^ {2}'?([\w-]+)'?: /gm),
    ].flatMap(([, name]) => [`${name}-icon`, `hidden-${name}-icon`]);
    const written = [...folders.flatMap(filesIn), ...folders.flatMap(stylesIn)]
      .map(textOf)
      .join('\n')
      .replaceAll(/var\(\s*--[\w-]+/g, '');
    const set = (name: string) =>
      themed.includes(name) ||
      icons.includes(name) ||
      new RegExp(String.raw`--${name}(?![\w-])`).test(written);
    const used = folders
      .flatMap(stylesIn)
      .flatMap((file) =>
        [...textOf(file).matchAll(/var\(\s*--([\w-]+)\s*\)/g)].map(
          ([, name]) => `${file} --${name ?? ''}`,
        ),
      );
    assert.deepStrictEqual(
      [
        ...new Set(
          used.filter((each) => !set(each.slice(each.indexOf(' --') + 3))),
        ),
      ],
      [],
    );
  });

  test('holds no literal NUL byte in a source file, writing it as an escape instead, as git took two test files with raw NUL bytes in their string literals for binary files', () => {
    const app = path.join(sources, '..');
    const sourceFiles = ['src', 'scripts'].flatMap((folder) =>
      fs
        .readdirSync(path.join(app, folder), {
          recursive: true,
          encoding: 'utf8',
        })
        .filter((file) => /\.[cm]?tsx?$/.test(file))
        .map((file) => `${folder}/${file.split(path.sep).join('/')}`),
    );
    assert.deepStrictEqual(
      sourceFiles
        .filter((file) => fs.readFileSync(path.join(app, file)).includes(0))
        .toSorted(),
      [],
    );
  });

  test('reads file inodes with bigint stats alone, never as a JavaScript number, as a 64-bit NTFS file reference number above 2^53 loses low bits in float64 so adjacent MFT records compare equal', () => {
    assert.deepStrictEqual(
      [
        'fs.statSync(file).ino',
        'fs.statSync(file, { bigint: true }).ino',
        'interface S { readonly ino: number }',
        'const f = (s: Stats) => s.ino;',
        'const s = await fs.promises.stat(file); s.ino',
        'const fn = fs.promises.stat; s.ino',
        'const opts = { stat: fs.promises.stat }; s.ino',
        'const { size, ino } = fs.statSync(file);',
        'const stamp = ({ size, ino }: Stats) => `${size} ${ino}`;',
        'const s = await fs\n  .stat(file); s.ino',
        'const s = await fs\n  .stat(file, { bigint: true }); s.ino',
        'fs.statSync(file, { bigint: true }).ino; fs.statSync(file).mtimeMs',
        's.ino; const dir = (await fs.promises.stat(file).catch(() => undefined))?.isDirectory();',
        'const bad = (await fs.promises.stat(file).catch(() => undefined))?.ino;',
        's.ino; const n = foo(fs.statSync(file)).size;',
        'const lstat = fs.promises.lstat.bind(fs.promises); Object.assign(await lstat(file, options), { ino: 0n, dev: 1n });',
        'type Stat = typeof fs.statSync; s.ino',
        'const s = await fs.promises.lstat(file, { bigint: true }); s.ino',
      ].map((sample) => floatInodeUses(sample).length > 0),
      [
        true,
        false,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        true,
        false,
        false,
        false,
        true,
        true,
        false,
        false,
        false,
      ],
    );
    const app = path.join(sources, '..');
    const sourceFiles = ['src', 'scripts'].flatMap((folder) =>
      fs
        .readdirSync(path.join(app, folder), {
          recursive: true,
          encoding: 'utf8',
        })
        .filter((file) => /\.[cm]?tsx?$/.test(file))
        .map((file) => `${folder}/${file.split(path.sep).join('/')}`)
        .filter((file) => file !== 'src/test/lessons.test.ts')
        .toSorted(),
    );
    assert.deepStrictEqual(
      sourceFiles.flatMap((file) => {
        const uses = floatInodeUses(
          fs.readFileSync(path.join(app, file), 'utf8'),
        );
        return uses.length > 0 ? [`${file}: ${uses.join(', ')}`] : [];
      }),
      [],
    );
  });
});
