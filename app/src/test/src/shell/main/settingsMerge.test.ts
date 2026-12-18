import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { mergeSettings } from '../../../../shell/main/settingsMerge';
import { plainOf } from '../../../../lib/shared/sentences';
import { strings } from '../../../../lib/shared/strings';
import { defaultCursorLook } from '../../../../lib/shared/cursorSettings';
import { defaultSettings } from '../../../helpers/fixtures';

const defaults = defaultSettings();

suite('Settings', () => {
  test('opens the list of commits of git 475 pixels wide and its files 300, giving the working-tree actions and file names comfortable room', () => {
    assert.deepStrictEqual(defaults.tools.git.columnWidths, [475, 300]);
  });

  test('draws the text of the app in Inter where it is installed, before the fonts of each system', () => {
    assert.strictEqual(
      defaults.fonts.family,
      "Inter, -apple-system, BlinkMacSystemFont, 'Segoe WPC', 'Segoe UI', system-ui, 'Ubuntu', 'Droid Sans', sans-serif",
    );
  });

  test('takes each setting the user changed over its default', () => {
    const { settings, problems } = mergeSettings(defaults, {
      tools: {
        viewer: { realSize: true },
        diff: { ignoreWhitespace: false },
        canvas: { showGrid: true },
        git: { columnWidths: [300, 200] },
      },
    });
    assert.strictEqual(defaults.tools.canvas.showGrid, false);
    assert.deepStrictEqual(settings, {
      ...defaults,
      tools: {
        ...defaults.tools,
        viewer: { ...defaults.tools.viewer, realSize: true },
        diff: { ...defaults.tools.diff, ignoreWhitespace: false },
        canvas: { ...defaults.tools.canvas, showGrid: true },
        git: { ...defaults.tools.git, columnWidths: [300, 200] },
      },
    });
    assert.deepStrictEqual(problems, []);
  });

  test('merges nested settings one key at a time', () => {
    const nested = { colors: { light: { a: '#111', b: '#222' } } };
    assert.deepStrictEqual(
      mergeSettings(nested, { colors: { light: { b: '#333' } } }).settings,
      { colors: { light: { a: '#111', b: '#333' } } },
    );
  });

  test('keeps the default of a setting it does not know or of the wrong kind, and says why', () => {
    const { settings, problems } = mergeSettings(defaults, {
      ignoreWhitespace: false,
      tools: {
        git: { ignoreWhitespaces: false, solo: 'yes', columnWidths: ['wide'] },
      },
    });
    assert.deepStrictEqual(settings, defaults);
    assert.deepStrictEqual(problems.map(plainOf), [
      'Unknown setting "ignoreWhitespace"',
      'Unknown setting "tools.git.ignoreWhitespaces"',
      '"tools.git.solo" should be a boolean',
      '"tools.git.columnWidths" should be a list of numbers',
    ]);
  });

  test('takes no null, list or object for a setting of another kind', () => {
    const { settings, problems } = mergeSettings(defaults, {
      fonts: null,
      scrolling: ['20px'],
      tools: { git: { solo: {}, autoFetchMinutes: [1] } },
    });
    assert.deepStrictEqual(settings, defaults);
    assert.deepStrictEqual(problems.map(plainOf), [
      '"fonts" should be an object',
      '"scrolling" should be an object',
      '"tools.git.solo" should be a boolean',
      '"tools.git.autoFetchMinutes" should be a number',
    ]);
    assert.deepStrictEqual(
      mergeSettings({ list: [] }, { list: 1 }).problems.map(plainOf),
      ['"list" should be a list'],
    );
  });

  test('takes any list for a setting whose default list is empty, as no item of it tells the kind', () => {
    assert.deepStrictEqual(
      mergeSettings({ list: [] }, { list: ['-l', '-i'] }),
      {
        settings: { list: ['-l', '-i'] },
        problems: [],
      },
    );
  });

  test('takes for the arguments of the shell, whose default list is empty, only a list of strings, and says why, as an argument of another kind was dropped without a word', () => {
    const { settings, problems } = mergeSettings(defaults, {
      tools: { terminal: { shellArgs: ['-l', 2] } },
    });
    assert.deepStrictEqual(settings, defaults);
    assert.deepStrictEqual(problems.map(plainOf), [
      '"tools.terminal.shellArgs" should be a list of strings',
    ]);
    assert.deepStrictEqual(
      mergeSettings(defaults, {
        tools: { terminal: { shellArgs: ['-l', '-i'] } },
      }).settings.tools.terminal.shellArgs,
      ['-l', '-i'],
    );
  });

  test('takes for the bookmarks of the commander, whose default list is empty, only a list of strings, and says why', () => {
    const { settings, problems } = mergeSettings(defaults, {
      tools: { commander: { bookmarks: ['C:\\Code', 2] } },
    });
    assert.deepStrictEqual(settings, defaults);
    assert.deepStrictEqual(problems.map(plainOf), [
      '"tools.commander.bookmarks" should be a list of strings',
    ]);
    assert.deepStrictEqual(
      mergeSettings(defaults, {
        tools: { commander: { bookmarks: ['C:\\Code', '/home/adam'] } },
      }).settings.tools.commander.bookmarks,
      ['C:\\Code', '/home/adam'],
    );
  });

  test('takes a list of objects whose every item has the keys of the first default item, each of its kind', () => {
    const fileColors = [
      { extensions: ['png', 'jpg'], colors: { light: '#a0a', dark: '#f0f' } },
    ];
    assert.deepStrictEqual(
      mergeSettings(defaults, { tools: { commander: { fileColors } } }),
      {
        settings: {
          ...defaults,
          tools: {
            ...defaults.tools,
            commander: { ...defaults.tools.commander, fileColors },
          },
        },
        problems: [],
      },
    );
  });

  test('takes "languages" and "executables" in place of the extensions of a color group of the commander', () => {
    const fileColors = [
      { extensions: ['png'], colors: { light: '#a0a', dark: '#f0f' } },
      { extensions: 'languages', colors: { light: '#a0a', dark: '#f0f' } },
      { extensions: 'executables', colors: { light: '#a0a', dark: '#f0f' } },
    ];
    const { settings, problems } = mergeSettings(defaults, {
      tools: { commander: { fileColors } },
    });
    assert.deepStrictEqual(settings.tools.commander.fileColors, fileColors);
    assert.deepStrictEqual(problems, []);
  });

  test('keeps the default of a list of objects with an item missing a key, having one it does not know or one of the wrong kind, and says why', () => {
    const { settings, problems } = mergeSettings(defaults, {
      tools: {
        commander: {
          fileColors: [
            { extensions: ['png'], colors: { light: '#a0a' } },
            { extensions: 'svg', colors: { light: '#a0a', dark: '#f0f' } },
            {
              extensions: ['gif'],
              colors: { light: '#a0a', dark: '#f0f' },
              bold: true,
            },
            'zip',
          ],
        },
      },
    });
    assert.deepStrictEqual(settings, defaults);
    assert.deepStrictEqual(problems.map(plainOf), [
      'Missing setting "tools.commander.fileColors[0].colors.dark"',
      '"tools.commander.fileColors[1].extensions" should be a list of strings or "languages" or "executables"',
      'Unknown setting "tools.commander.fileColors[2].bold"',
      '"tools.commander.fileColors[3]" should be an object',
    ]);
  });

  test('keeps the default of a color, font or size that CSS would not take whole, and says why, as one bracket left open swallowed the rest of the theme', () => {
    const { settings, problems } = mergeSettings(defaults, {
      colors: {
        light: { foreground: 'rgb(0, 0, 0', background: 'rgb(0 0 0 / 50%)' },
        dark: { foreground: 'red; color: blue' },
      },
      fonts: { family: "'Segoe UI, sans-serif", size: '13px' },
      scrolling: { scrollbarSize: 'calc(10px + 2px)' },
      tools: { git: { colors: { dark: { bubble: '#444 }' } } } },
    });
    assert.deepStrictEqual(problems, [
      strings.settings.notCssValue('colors.light.foreground'),
      strings.settings.notCssValue('colors.dark.foreground'),
      strings.settings.notCssValue('fonts.family'),
      strings.settings.notCssValue('tools.git.colors.dark.bubble'),
    ]);
    assert.strictEqual(
      settings.colors.light.foreground,
      defaults.colors.light.foreground,
    );
    assert.strictEqual(settings.colors.light.background, 'rgb(0 0 0 / 50%)');
    assert.strictEqual(settings.fonts.family, defaults.fonts.family);
    assert.strictEqual(settings.fonts.size, '13px');
    assert.strictEqual(settings.scrolling.scrollbarSize, 'calc(10px + 2px)');
    assert.strictEqual(
      settings.tools.git.colors.dark.bubble,
      defaults.tools.git.colors.dark.bubble,
    );
  });

  test('keeps the default color groups of the commander when the color of one is no CSS value whole, and says why, as the theme writes each into its CSS as it writes the colors', () => {
    const { settings, problems } = mergeSettings(defaults, {
      tools: {
        commander: {
          fileColors: [
            { extensions: ['png'], colors: { light: '#a0a', dark: '#f0f' } },
            {
              extensions: ['svg'],
              colors: { light: 'red; } body { display: none', dark: '#f0f' },
            },
            { extensions: ['gif'], colors: { light: '#a0a', dark: 'red\\' } },
          ],
        },
      },
    });
    assert.deepStrictEqual(settings, defaults);
    assert.deepStrictEqual(problems, [
      strings.settings.notCssValue(
        'tools.commander.fileColors[1].colors.light',
      ),
      strings.settings.notCssValue('tools.commander.fileColors[2].colors.dark'),
    ]);
  });

  test('keeps the default of a color, font or size with a backslash, a comment or a control character, and says why, as CSS read past its end into the rest of the theme', () => {
    const { settings, problems } = mergeSettings(defaults, {
      radius: 'round',
      colors: { light: { foreground: '12px /* big' } },
      fonts: { family: '"\\"', monospaceFamily: '"Cascadia\nCode"' },
      scrolling: { scrollbarSizeWithMarkers: '12px\\' },
    });
    assert.deepStrictEqual(problems, [
      strings.settings.shouldBeSize('radius'),
      strings.settings.notCssValue('colors.light.foreground'),
      strings.settings.notCssValue('fonts.family'),
      strings.settings.notCssValue('fonts.monospaceFamily'),
      strings.settings.notCssValue('scrolling.scrollbarSizeWithMarkers'),
    ]);
    assert.strictEqual(settings.radius, defaults.radius);
    assert.strictEqual(
      mergeSettings(defaults, { radius: '0px' }).settings.radius,
      '0px',
    );
    assert.strictEqual(
      settings.colors.light.foreground,
      defaults.colors.light.foreground,
    );
    assert.strictEqual(settings.fonts.family, defaults.fonts.family);
    assert.strictEqual(
      settings.fonts.monospaceFamily,
      defaults.fonts.monospaceFamily,
    );
    assert.strictEqual(
      settings.scrolling.scrollbarSizeWithMarkers,
      defaults.scrolling.scrollbarSizeWithMarkers,
    );
  });

  test('knows no setting by a name every object has', () => {
    const { settings, problems } = mergeSettings(
      defaults,
      JSON.parse('{ "toString": 1, "__proto__": { "solo": true } }'),
    );
    assert.deepStrictEqual(settings, defaults);
    assert.strictEqual(Object.getPrototypeOf(settings), Object.prototype);
    assert.deepStrictEqual(problems.map(plainOf), [
      'Unknown setting "toString"',
      'Unknown setting "__proto__"',
    ]);
  });

  test('keeps the default of a setting set to none of its choices, and names them', () => {
    const { settings, problems } = mergeSettings(defaults, {
      tools: { diff: { diffLayout: 'sideways' } },
    });
    assert.deepStrictEqual(settings, defaults);
    assert.deepStrictEqual(problems.map(plainOf), [
      '"tools.diff.diffLayout" should be "inline" or "sideBySide"',
    ]);
    assert.strictEqual(
      mergeSettings(defaults, { tools: { diff: { diffLayout: 'inline' } } })
        .settings.tools.diff.diffLayout,
      'inline',
    );
  });

  test('takes a block, a bar, an underline or an outline as the style of the cursor, keeping a blinking block of a bar two pixels wide by default, as the fallback of the page has it', () => {
    assert.deepStrictEqual(defaults.cursor, {
      style: 'block',
      width: 2,
      blink: true,
    });
    assert.deepStrictEqual(defaults.cursor, defaultCursorLook);
    const { settings, problems } = mergeSettings(defaults, {
      cursor: { style: 'beam', width: 3 },
    });
    assert.deepStrictEqual(settings.cursor, {
      ...defaults.cursor,
      width: 3,
    });
    assert.deepStrictEqual(problems.map(plainOf), [
      '"cursor.style" should be "block" or "bar" or "underline" or "outline"',
    ]);
    assert.strictEqual(
      mergeSettings(defaults, { cursor: { style: 'bar' } }).settings.cursor
        .style,
      'bar',
    );
  });

  test('keeps the defaults for user settings that are no object', () => {
    assert.deepStrictEqual(mergeSettings(defaults, [1]), {
      settings: defaults,
      problems: ['The user settings are not a JSON object'],
    });
  });

  test('rejects non-positive, non-finite, or out-of-range numeric font, cursor, and layout settings', () => {
    const { settings, problems } = mergeSettings(defaults, {
      fonts: { lineHeight: 0, monospaceLineHeight: -2 },
      cursor: { width: 0 },
      scrolling: { wheelRows: 51 },
      tabs: { recentFolders: 51 },
      tooltips: { delayMilliseconds: 10_001 },
      notices: { info: { leastSeconds: 0 } },
      text: { tabSize: 0 },
      tools: {
        editor: { indentSize: 0 },
        terminal: { scrollback: 100_001 },
      },
    });
    assert.strictEqual(settings.fonts.lineHeight, defaults.fonts.lineHeight);
    assert.strictEqual(
      settings.fonts.monospaceLineHeight,
      defaults.fonts.monospaceLineHeight,
    );
    assert.strictEqual(settings.cursor.width, defaults.cursor.width);
    assert.strictEqual(
      settings.scrolling.wheelRows,
      defaults.scrolling.wheelRows,
    );
    assert.strictEqual(
      settings.tabs.recentFolders,
      defaults.tabs.recentFolders,
    );
    assert.strictEqual(
      settings.tooltips.delayMilliseconds,
      defaults.tooltips.delayMilliseconds,
    );
    assert.strictEqual(
      settings.notices.info.leastSeconds,
      defaults.notices.info.leastSeconds,
    );
    assert.strictEqual(settings.text.tabSize, defaults.text.tabSize);
    assert.strictEqual(
      settings.tools.editor.indentSize,
      defaults.tools.editor.indentSize,
    );
    assert.strictEqual(
      settings.tools.terminal.scrollback,
      defaults.tools.terminal.scrollback,
    );
    assert.strictEqual(problems.length, 10);

    const nanRun = mergeSettings(defaults, {
      fonts: { monospaceLineHeight: Number.NaN },
    });
    assert.strictEqual(
      nanRun.settings.fonts.monospaceLineHeight,
      defaults.fonts.monospaceLineHeight,
    );
    assert.strictEqual(nanRun.problems.length, 1);
  });

  test('validates and normalizes commander rename presets, rejecting malformed lists and entries', () => {
    const partial = mergeSettings(defaults, {
      tools: {
        commander: {
          renamePresets: [{ name: '  Photos  ', template: '[date]_[name]' }],
        },
      },
    });
    assert.deepStrictEqual(partial.problems, []);
    assert.deepStrictEqual(partial.settings.tools.commander.renamePresets, [
      {
        name: 'Photos',
        template: '[date]_[name]',
        find: '',
        findOptions: { caseSensitive: false, wholeWord: false, regex: false },
        replace: '',
        firstOnly: false,
        counterStart: 1,
        counterStep: 1,
        counterDigits: 2,
        perFolder: false,
        autoNumberDuplicates: false,
        caseMode: 'unchanged',
      },
    ]);

    const badKind = mergeSettings(defaults, {
      tools: { commander: { renamePresets: 'not-a-list' } },
    });
    assert.deepStrictEqual(badKind.settings, defaults);
    assert.deepStrictEqual(badKind.problems.map(plainOf), [
      '"tools.commander.renamePresets" should be a list of objects',
    ]);

    const badItems = mergeSettings(defaults, {
      tools: {
        commander: {
          renamePresets: [
            null,
            {},
            { name: '   ', template: '[name]' },
            { name: 'Bad case', template: '[name]', caseMode: 'shout' },
            { name: 'Bad step', template: '[name]', counterStep: 0 },
            { name: 'Extra key', template: '[name]', unexpected: true },
            {
              name: 'Extra find option',
              template: '[name]',
              findOptions: {
                caseSensitive: false,
                wholeWord: false,
                regex: false,
                extra: true,
              },
            },
          ],
        },
      },
    });
    assert.deepStrictEqual(badItems.settings, defaults);
    assert.deepStrictEqual(badItems.problems.map(plainOf), [
      '"tools.commander.renamePresets[0]" should be an object',
      '"tools.commander.renamePresets[1]" is not valid',
      '"tools.commander.renamePresets[2]" is not valid',
      '"tools.commander.renamePresets[3]" is not valid',
      '"tools.commander.renamePresets[4]" is not valid',
      '"tools.commander.renamePresets[5]" is not valid',
      '"tools.commander.renamePresets[6]" is not valid',
    ]);
  });

  test('validates and normalizes commander image presets, rejecting malformed lists and entries', () => {
    const partial = mergeSettings(defaults, {
      tools: {
        commander: {
          imagePresets: [
            { name: '  iPhone 4K  ', width: 4032, height: 4032, quality: 66 },
          ],
        },
      },
    });
    assert.deepStrictEqual(partial.problems, []);
    assert.deepStrictEqual(partial.settings.tools.commander.imagePresets, [
      {
        name: 'iPhone 4K',
        mode: 'fit',
        width: 4032,
        height: 4032,
        percent: 50,
        dontEnlarge: true,
        ignoreOrientation: true,
        format: 'keep',
        quality: 66,
        outputMode: 'overwrite',
        suffix: '-resized',
        keepMetadata: true,
        keepDates: true,
      },
    ]);

    const badKind = mergeSettings(defaults, {
      tools: { commander: { imagePresets: 'not-a-list' } },
    });
    assert.deepStrictEqual(badKind.settings, defaults);
    assert.deepStrictEqual(badKind.problems.map(plainOf), [
      '"tools.commander.imagePresets" should be a list of objects',
    ]);

    const badItems = mergeSettings(defaults, {
      tools: {
        commander: {
          imagePresets: [
            null,
            {},
            { name: '   ' },
            { name: 'Bad mode', mode: 'crop' },
            { name: 'Bad quality', quality: 0 },
            { name: 'Extra key', unexpected: true },
          ],
        },
      },
    });
    assert.deepStrictEqual(badItems.settings, defaults);
    assert.deepStrictEqual(badItems.problems.map(plainOf), [
      '"tools.commander.imagePresets[0]" should be an object',
      '"tools.commander.imagePresets[1]" is not valid',
      '"tools.commander.imagePresets[2]" is not valid',
      '"tools.commander.imagePresets[3]" is not valid',
      '"tools.commander.imagePresets[4]" is not valid',
      '"tools.commander.imagePresets[5]" is not valid',
    ]);
  });

  test('enforces commander column bounds and integers, thumbnail bounds and minimums, integer settings, git column width counts and range, and editor file rule line endings', () => {
    const rejected = mergeSettings(defaults, {
      tools: {
        commander: {
          columns: { extension: 0, size: 101, date: 10.5 },
          thumbnailSize: 0,
          thumbnailCacheMegabytes: 15,
        },
        git: { columnWidths: [400] },
        editor: {
          files: [{ extensions: ['ts'], endOfLine: 'bogus' }],
        },
      },
    });
    assert.deepStrictEqual(rejected.settings, defaults);
    assert.deepStrictEqual(rejected.problems.map(plainOf), [
      '"tools.commander.columns.extension" should be between 1 and 100',
      '"tools.commander.columns.size" should be between 1 and 100',
      '"tools.commander.columns.date" should be a whole number',
      '"tools.commander.thumbnailSize" should be between 16 and 1024',
      '"tools.commander.thumbnailCacheMegabytes" should be at least 16',
      '"tools.git.columnWidths" is not valid',
      '"tools.editor.files[0].endOfLine" should be "lf" or "crlf" or "cr"',
    ]);

    const fractional = mergeSettings(defaults, {
      tabs: { recentFolders: 5.5 },
      scrolling: { wheelRows: 2.5 },
      tooltips: { delayMilliseconds: 100.5, characterDelayMilliseconds: 10.5 },
      cursor: { width: 2.5 },
      text: { tabSize: 4.5 },
      tools: {
        terminal: { scrollback: 100.5 },
        commander: { thumbnailSize: 128.5 },
        editor: { indentSize: 2.5 },
      },
    });
    assert.deepStrictEqual(fractional.settings, defaults);
    assert.deepStrictEqual(fractional.problems.map(plainOf), [
      '"tabs.recentFolders" should be a whole number',
      '"scrolling.wheelRows" should be a whole number',
      '"tooltips.delayMilliseconds" should be a whole number',
      '"tooltips.characterDelayMilliseconds" should be a whole number',
      '"cursor.width" should be a whole number',
      '"text.tabSize" should be a whole number',
      '"tools.terminal.scrollback" should be a whole number',
      '"tools.commander.thumbnailSize" should be a whole number',
      '"tools.editor.indentSize" should be a whole number',
    ]);

    const outOfRangeGitWidths = mergeSettings(defaults, {
      tools: { git: { columnWidths: [-1, 100_001] } },
    });
    assert.deepStrictEqual(outOfRangeGitWidths.settings, defaults);
    assert.deepStrictEqual(outOfRangeGitWidths.problems.map(plainOf), [
      '"tools.git.columnWidths" is not valid',
    ]);

    const accepted = mergeSettings(defaults, {
      tools: {
        commander: {
          columns: { extension: 1, size: 100, date: 20 },
          thumbnailSize: 16,
          thumbnailCacheMegabytes: 16,
        },
        git: { columnWidths: [0, 100_000] },
        editor: {
          files: [{ extensions: ['ts'], endOfLine: 'lf' }],
        },
      },
    });
    assert.deepStrictEqual(accepted.problems, []);
    assert.deepStrictEqual(accepted.settings.tools.commander.columns, {
      extension: 1,
      size: 100,
      date: 20,
    });
    assert.strictEqual(accepted.settings.tools.commander.thumbnailSize, 16);
    assert.strictEqual(
      accepted.settings.tools.commander.thumbnailCacheMegabytes,
      16,
    );
    assert.deepStrictEqual(
      accepted.settings.tools.git.columnWidths,
      [0, 100_000],
    );
    assert.deepStrictEqual(accepted.settings.tools.editor.files, [
      { extensions: ['ts'], endOfLine: 'lf' },
    ]);
  });

  test('rejects disallowed or multi-call CSS functions while allowing standard color and math functions', () => {
    const { settings, problems } = mergeSettings(defaults, {
      radius: 'url(https://evil.example/x)',
      scrolling: {
        scrollbarSize: 'calc(10px + 2px) bogus()',
        scrollbarSizeWithMarkers: 'clamp(8px, 1vw, 16px)',
      },
      colors: {
        light: {
          foreground: 'rgb(0, 0, 0) bogus()',
          background: 'color-mix(in srgb, oklch(0.9 0.01 0) 80%, transparent)',
          focus: 'color-mix(in srgb, url(https://evil.example/a), red)',
          border: 'var(--x, -webkit-image-set("https://evil.example/a" 1x))',
        },
        dark: {
          foreground: 'var(--x, 1"a"url(https://evil.example/a))',
        },
      },
    });
    assert.deepStrictEqual(problems, [
      strings.settings.shouldBeSize('radius'),
      strings.settings.shouldBeSize('scrolling.scrollbarSize'),
      strings.settings.shouldBeColor('colors.light.foreground'),
      strings.settings.shouldBeColor('colors.light.focus'),
      strings.settings.shouldBeColor('colors.light.border'),
      strings.settings.shouldBeColor('colors.dark.foreground'),
    ]);
    assert.strictEqual(
      settings.scrolling.scrollbarSizeWithMarkers,
      'clamp(8px, 1vw, 16px)',
    );
    assert.strictEqual(
      settings.colors.light.background,
      'color-mix(in srgb, oklch(0.9 0.01 0) 80%, transparent)',
    );
    assert.strictEqual(settings.radius, defaults.radius);
  });

  test('refuses a size without its unit, a color there is none of and a percentage that is none, as a font size of 14 broke the layout of every window', () => {
    const problemsOf = (path: string, value: unknown) =>
      mergeSettings(
        defaults,
        path
          .split('.')
          .reduceRight<unknown>((inner, key) => ({ [key]: inner }), value),
      ).problems.map(plainOf);
    const { settings } = strings;
    for (const [path, refused, taken, problem] of [
      [
        'fonts.size',
        ['14', '-3px', 'px', 'big'],
        ['14px', '0.9rem', 'calc(1px * 12)', ' 13px '],
        settings.shouldBeSize,
      ],
      ['scrolling.scrollbarSize', ['18'], ['18px'], settings.shouldBeSize],
      [
        'colors.dark.focus',
        ['notacolor', '#12', '12px', 'red blue'],
        ['#123', '#12345678', 'RebeccaPurple', 'oklch(0.7 0.1 20)', 'var(--x)'],
        settings.shouldBeColor,
      ],
      [
        'tools.git.colors.light.bubble',
        ['bluish'],
        ['blue'],
        settings.shouldBeColor,
      ],
      [
        'colors.dark.hidden-file',
        ['50', 'red'],
        ['50%'],
        settings.shouldBePercentage,
      ],
      ['fonts.family', ['', '  '], ['Inter'], settings.notCssValue],
      [
        'tools.capture.shortcut',
        ['Ctrl+Shft+S', 'other'],
        ['', 'Ctrl+Shift+S', 'Ctrl+Í'],
        settings.shouldBeShortcut,
      ],
    ] as const) {
      for (const value of refused) {
        assert.deepStrictEqual(
          problemsOf(path, value),
          [plainOf(problem(path))],
          `${path} ${value}`,
        );
      }
      for (const value of taken) {
        assert.deepStrictEqual(problemsOf(path, value), [], `${path} ${value}`);
      }
    }
    assert.deepStrictEqual(mergeSettings(defaults, defaults).problems, []);
  });

  test('takes as the save folder only a whole path or one from the home folder, and says why, as any other led to wherever the app was started from', () => {
    const { settings, problems } = mergeSettings(
      { saveFolder: '' },
      { saveFolder: 'Pictures/captures' },
    );
    assert.deepStrictEqual(settings, { saveFolder: '' });
    assert.deepStrictEqual(problems, [
      strings.settings.shouldBeFullFolder('saveFolder'),
    ]);
    for (const saveFolder of ['~/Pictures', '/captures', '']) {
      assert.deepStrictEqual(
        mergeSettings({ saveFolder: '' }, { saveFolder }),
        {
          settings: { saveFolder },
          problems: [],
        },
      );
    }
  });

  test('takes the colors of the system by their names, as Highlight, in a color and in a list of them', () => {
    for (const color of [
      'Highlight',
      'AccentColor',
      'CanvasText',
      'graytext',
    ]) {
      const { problems } = mergeSettings(defaults, {
        colors: { light: { focus: color } },
        tools: {
          commander: {
            fileColors: [
              { extensions: ['a'], colors: { light: color, dark: color } },
            ],
          },
        },
      });
      assert.deepStrictEqual(problems, [], color);
    }
  });
});
