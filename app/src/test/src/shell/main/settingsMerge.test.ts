import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { mergeSettings } from '../../../../shell/main/settingsMerge';
import { plainOf } from '../../../../lib/shared/sentences';
import { strings } from '../../../../lib/shared/strings';
import { defaultCursorLook } from '../../../../lib/shared/cursorSettings';
import { defaultSettings } from '../../../helpers/fixtures';

const defaults = defaultSettings();

suite('Settings', () => {
  test('opens the list of commits of git 475 pixels wide and its files 275, as the font of the app sets a subject in less room than the monospace font did', () => {
    assert.deepStrictEqual(defaults.tools.git.columnWidths, [475, 275]);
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
      colors: { light: { foreground: '12px /* big' } },
      fonts: { family: '"\\"', monospaceFamily: '"Cascadia\nCode"' },
      scrolling: { scrollbarSizeWithMarkers: '12px\\' },
    });
    assert.deepStrictEqual(problems, [
      strings.settings.notCssValue('colors.light.foreground'),
      strings.settings.notCssValue('fonts.family'),
      strings.settings.notCssValue('fonts.monospaceFamily'),
      strings.settings.notCssValue('scrolling.scrollbarSizeWithMarkers'),
    ]);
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
});
