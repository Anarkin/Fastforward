import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { readDefaults, settingLeaves } from '../../../../shell/main/settings';
import {
  mergeSettings,
  settingBounds,
  settingChoices,
} from '../../../../shell/main/settingsMerge';
import {
  toolSettingIntegers,
  toolSettingListKinds,
  toolSettingMinimums,
  toolSettingParsers,
  toolSettingStandIns,
} from '../../../../shell/shared/tools';
import { isRecord } from '../../../../lib/shared/objects';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

const defaultsPath = path.join(
  __dirname,
  '../../../../shell/main/settings.json',
);

function valuesAtPath(root: unknown, dotted: string): readonly unknown[] {
  const segments = dotted.split('.');
  let current: unknown[] = [root];
  for (const segment of segments) {
    const isList = segment.endsWith('[]');
    const key = isList ? segment.slice(0, -2) : segment;
    const next: unknown[] = [];
    for (const node of current) {
      if (!isRecord(node) || !Object.hasOwn(node, key)) {
        return [];
      }
      const child = node[key];
      if (isList) {
        if (!Array.isArray(child) || child.length === 0) {
          return [];
        }
        next.push(...child);
      } else {
        next.push(child);
      }
    }
    current = next;
  }
  return current;
}

suite('Default settings schema', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('default-settings');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  const writeFile = (name: string, content: unknown): string => {
    const file = path.join(folder, name);
    fs.writeFileSync(file, JSON.stringify(content, null, 2));
    return file;
  };

  test('reads and validates the bundled settings.json without assertion', () => {
    const settings = readDefaults(defaultsPath);
    const raw: unknown = JSON.parse(fs.readFileSync(defaultsPath, 'utf8'));
    assert.deepStrictEqual(settings, raw);
  });

  test('tells the shape of every setting, each its bounds and choices as the merge of the user settings holds it to', () => {
    const defaults = readDefaults(defaultsPath);
    const leaves = settingLeaves(defaults).map(({ keys, shape }) => ({
      name: keys.join('.'),
      shape,
    }));
    const named = new Set(leaves.map(({ name }) => name));
    for (const name of named) {
      assert.strictEqual(valuesAtPath(defaults, name).length, 1, name);
    }
    const leavesIn = (value: unknown): number =>
      isRecord(value)
        ? Object.values(value).reduce<number>(
            (sum, each) => sum + leavesIn(each),
            0,
          )
        : 1;
    assert.strictEqual(leaves.length, leavesIn(defaults));
    const bounds = leaves.flatMap(({ name, shape }) =>
      shape.kind === 'number' &&
      shape.min !== undefined &&
      shape.max !== undefined
        ? [[name, [shape.min, shape.max]] as const]
        : [],
    );
    assert.deepStrictEqual(new Map(bounds), new Map(settingBounds));
    const choices = leaves.flatMap(({ name, shape }) =>
      shape.kind === 'choice' ? [[name, shape.choices] as const] : [],
    );
    assert.deepStrictEqual(
      new Map(choices),
      new Map([...settingChoices].filter(([name]) => !name.includes('[]'))),
    );
  });

  test('rejects non-object JSON files', () => {
    for (const bad of [[], null, 'text', 42]) {
      const file = writeFile('bad.json', bad);
      assert.throws(() => readDefaults(file), /is not a JSON object/);
    }
  });

  test('rejects missing fields, unknown keys, wrong types, out-of-range numbers, invalid choices and unsafe CSS values or keys', () => {
    const base = readDefaults(defaultsPath);
    const { fonts: _missingFonts, ...withoutFonts } = base;
    const cases: readonly [string, unknown][] = [
      ['missing section', withoutFonts],
      ['unknown top-level key', { ...base, extra: true }],
      [
        'wrong primitive type',
        { ...base, windows: { ...base.windows, openingAnimation: 'true' } },
      ],
      [
        'wrong element type in shellArgs',
        {
          ...base,
          tools: {
            ...base.tools,
            terminal: { ...base.tools.terminal, shellArgs: [1] },
          },
        },
      ],
      ['wrong saveFolder type', { ...base, saveFolder: 123 }],
      ['invalid theme choice', { ...base, theme: 'sepia' }],
      ['unsafe CSS radius', { ...base, radius: '4px; } body {}' }],
      [
        'invalid editor file rule endOfLine',
        {
          ...base,
          tools: {
            ...base.tools,
            editor: {
              ...base.tools.editor,
              files: [{ extensions: ['bat'], endOfLine: 'invalid' }],
            },
          },
        },
      ],
      [
        'non-integer commander column width',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: {
              ...base.tools.commander,
              columns: { ...base.tools.commander.columns, extension: 10.5 },
            },
          },
        },
      ],
      [
        'out-of-bounds lineHeight',
        { ...base, fonts: { ...base.fonts, lineHeight: 0 } },
      ],
      [
        'unsafe CSS color value',
        {
          ...base,
          colors: {
            ...base.colors,
            light: {
              ...base.colors.light,
              foreground: 'red; } body { display: none',
            },
          },
        },
      ],
      [
        'unsafe CSS palette key name',
        {
          ...base,
          colors: {
            ...base.colors,
            light: {
              ...base.colors.light,
              'bad; } body { display: none': '#000',
            },
          },
        },
      ],
      [
        'unsafe CSS font value',
        { ...base, fonts: { ...base.fonts, family: 'Inter; } body {}' } },
      ],
      [
        'unsafe CSS scrollbar size',
        {
          ...base,
          scrolling: { ...base.scrolling, scrollbarSize: '18px /* comment' },
        },
      ],
      [
        'unsafe CSS fileColors value',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: {
              ...base.tools.commander,
              fileColors: [
                {
                  extensions: ['png'],
                  colors: { light: '#000; }', dark: '#fff' },
                },
              ],
            },
          },
        },
      ],
      [
        'invalid git columnWidths length',
        {
          ...base,
          tools: {
            ...base.tools,
            git: { ...base.tools.git, columnWidths: [400] },
          },
        },
      ],
      [
        'wrong canvas showGrid type',
        {
          ...base,
          tools: { ...base.tools, canvas: { showGrid: 'yes' } },
        },
      ],
      [
        'unknown canvas setting',
        {
          ...base,
          tools: { ...base.tools, canvas: { showGrid: true, grid: true } },
        },
      ],
      [
        'wrong awake enabled type',
        {
          ...base,
          tools: { ...base.tools, awake: { enabled: 'yes' } },
        },
      ],
      [
        'unknown awake setting',
        {
          ...base,
          tools: { ...base.tools, awake: { enabled: false, period: 30 } },
        },
      ],
      [
        'out-of-bounds terminal scrollback',
        {
          ...base,
          tools: {
            ...base.tools,
            terminal: { ...base.tools.terminal, scrollback: -1 },
          },
        },
      ],
      [
        'invalid fileColors stand-in',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: {
              ...base.tools.commander,
              fileColors: [
                {
                  extensions: 'unknownGroup',
                  colors: { light: '#000', dark: '#fff' },
                },
              ],
            },
          },
        },
      ],
      [
        'null commander renamePreset',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: { ...base.tools.commander, renamePresets: [null] },
          },
        },
      ],
      [
        'blank commander renamePreset name',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: {
              ...base.tools.commander,
              renamePresets: [{ name: '   ', template: '[name]' }],
            },
          },
        },
      ],
      [
        'unknown commander renamePreset field',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: {
              ...base.tools.commander,
              renamePresets: [
                { name: 'Photos', template: '[name]', unexpected: true },
              ],
            },
          },
        },
      ],
      [
        'null commander imagePreset',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: { ...base.tools.commander, imagePresets: [null] },
          },
        },
      ],
      [
        'blank commander imagePreset name',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: {
              ...base.tools.commander,
              imagePresets: [{ name: '   ', mode: 'fit' }],
            },
          },
        },
      ],
      [
        'unknown commander imagePreset field',
        {
          ...base,
          tools: {
            ...base.tools,
            commander: {
              ...base.tools.commander,
              imagePresets: [{ name: 'Photos', mode: 'fit', unexpected: true }],
            },
          },
        },
      ],
    ];

    for (const [label, candidate] of cases) {
      const file = writeFile(
        `${label.replaceAll(/\W+/g, '-')}.json`,
        candidate,
      );
      assert.throws(
        () => readDefaults(file),
        /has invalid default settings/,
        label,
      );
    }
  });

  test('resolves every dotted setting path in bounds, choices, list kinds and stand-ins against settings.json', () => {
    const defaults = readDefaults(defaultsPath);

    for (const [dotted, [min, max]] of settingBounds) {
      const found = valuesAtPath(defaults, dotted);
      assert.strictEqual(found.length, 1, dotted);
      const [value] = found;
      assert.strictEqual(typeof value, 'number', dotted);
      assert.ok(
        typeof value === 'number' && value >= min && value <= max,
        `${dotted} = ${String(value)} outside [${min}, ${max}]`,
      );
    }

    for (const [dotted, allowed] of settingChoices) {
      const found = valuesAtPath(defaults, dotted);
      if (dotted.includes('[]')) {
        assert.ok(found.length > 0, dotted);
      } else {
        assert.strictEqual(found.length, 1, dotted);
      }
      for (const value of found) {
        assert.ok(
          typeof value === 'string' && allowed.includes(value),
          `${dotted} = ${String(value)} not in ${allowed.join(', ')}`,
        );
      }
    }

    for (const [dotted, min] of toolSettingMinimums) {
      const found = valuesAtPath(defaults, dotted);
      assert.strictEqual(found.length, 1, dotted);
      const [value] = found;
      assert.ok(
        typeof value === 'number' && value >= min,
        `${dotted} = ${String(value)} below ${min}`,
      );
    }

    for (const dotted of toolSettingIntegers) {
      const found = valuesAtPath(defaults, dotted);
      assert.strictEqual(found.length, 1, dotted);
      const [value] = found;
      assert.ok(
        typeof value === 'number' && Number.isSafeInteger(value),
        `${dotted} = ${String(value)} is not an integer`,
      );
    }

    for (const [dotted, parser] of toolSettingParsers) {
      const found = valuesAtPath(defaults, dotted);
      assert.strictEqual(found.length, 1, dotted);
      assert.strictEqual(parser.parse(found[0], dotted).ok, true, dotted);
    }

    for (const [dotted] of toolSettingListKinds) {
      const found = valuesAtPath(defaults, dotted);
      assert.strictEqual(found.length, 1, dotted);
      assert.ok(Array.isArray(found[0]), dotted);
    }

    for (const [dotted, standIns] of toolSettingStandIns) {
      const found = valuesAtPath(defaults, dotted);
      assert.ok(found.length > 0, dotted);
      for (const value of found) {
        assert.ok(
          Array.isArray(value) ||
            (typeof value === 'string' && standIns.includes(value)),
          `${dotted} has unexpected value ${String(value)}`,
        );
      }
    }
  });

  test('keeps merged user settings valid under the full settings schema', () => {
    const defaults = readDefaults(defaultsPath);
    const overrides: readonly unknown[] = [
      {
        tools: {
          commander: {
            renamePresets: [null, { name: '   ', template: '[name]' }],
            columns: { extension: 0, size: 10.5, date: 999 },
            thumbnailSize: -1,
            thumbnailCacheMegabytes: -1,
          },
          git: { columnWidths: [400] },
          editor: { files: [{ extensions: ['ts'], endOfLine: 'bogus' }] },
        },
      },
      {
        tools: {
          commander: {
            renamePresets: [{ name: '  Photos  ', template: '[date]_[name]' }],
            columns: { extension: 1, size: 100, date: 20 },
            thumbnailSize: 64,
            thumbnailCacheMegabytes: 16,
          },
          git: { columnWidths: [300, 200] },
          editor: { files: [{ extensions: ['ts'], endOfLine: 'lf' }] },
          awake: { enabled: true },
        },
      },
    ];
    for (const [index, override] of overrides.entries()) {
      const { settings } = mergeSettings(defaults, override);
      const file = writeFile(`merged-${index}.json`, settings);
      assert.deepStrictEqual(readDefaults(file), settings);
    }
    const mergedAwake = mergeSettings(defaults, {
      tools: { awake: { enabled: true } },
    });
    assert.deepStrictEqual(mergedAwake.problems, []);
    assert.strictEqual(mergedAwake.settings.tools.awake.enabled, true);
    assert.strictEqual(defaults.tools.awake.enabled, false);
  });
});
