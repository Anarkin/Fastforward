import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { isRecord } from '../../../../../lib/shared/objects';
import { settingLeaves } from '../../../../../shell/main/settings';
import {
  looseSection,
  partOf,
  rowPathOf,
  sectionOf,
} from '../../../../../tools/settings/page/paths';
import { sides } from '../../../../../tools/settings/page/values';
import { defaultSettings } from '../../../../helpers/fixtures';
import { read, sourceFiles } from '../../../../helpers/sourceGraph';

function namedSettingPaths(text: string, paths: ReadonlySet<string>): string[] {
  const withoutImports = text.replaceAll(/^import\b[\s\S]*?;\s*$/gm, '');
  return [
    ...new Set(
      Array.from(
        withoutImports.matchAll(/'([^'\\\n]+)'|"([^"\\\n]+)"|`([^`\\\n$]+)`/g),
        ([, single, double, backtick]) => single ?? double ?? backtick ?? '',
      ).filter((literal) => paths.has(literal)),
    ),
  ];
}

const defaults = defaultSettings();

const leaves = settingLeaves(defaults).map(({ keys }) => ({
  path: keys.join('.'),
  keys,
}));

suite('Paths of the settings', () => {
  test('give each object of the settings a section of its own, and the settings in none one together, so no setting is grouped by a list kept by hand', () => {
    const { tools, ...own } = defaults;
    const objects = Object.entries(own)
      .filter(([, value]) => isRecord(value))
      .map(([name]) => name);
    const toolSections = Object.keys(tools).map((tool) => `tools.${tool}`);
    const sections = [...new Set(leaves.map(({ path }) => sectionOf(path)))];
    assert.deepStrictEqual(
      sections.toSorted(),
      [looseSection, ...objects, ...toolSections].toSorted(),
    );
    assert.ok(!objects.includes(looseSection));
    assert.deepStrictEqual(
      sections.filter((section) => partOf(section) === 'general').toSorted(),
      [looseSection, ...objects].toSorted(),
    );
    assert.deepStrictEqual(
      sections.filter((section) => partOf(section) === 'background'),
      ['tools.awake', 'tools.capture', 'tools.sizer'],
    );
  });

  test('tell the row the light and the dark side of a setting share, both of every one there', () => {
    assert.deepStrictEqual(
      [
        'tools.terminal.colors.light.icon',
        'colors.dark.focus',
        'cursor.width',
        'theme',
      ].map(rowPathOf),
      [
        'tools.terminal.colors.{light|dark}.icon',
        'colors.{light|dark}.focus',
        'cursor.width',
        'theme',
      ],
    );
    const rows = new Map<string, string[]>();
    for (const { path, keys } of leaves) {
      const row = rowPathOf(path);
      rows.set(row, [...(rows.get(row) ?? []), keys.at(-2) ?? '']);
    }
    for (const [row, own] of rows) {
      if (row.includes('{')) {
        assert.deepStrictEqual(own, sides, row);
      } else {
        assert.strictEqual(own.length, 1, row);
      }
    }
  });

  test('draw every setting from its shape alone without branching on any setting path in the settings page, so a setting added to settings.json and its schema is editable automatically', () => {
    const known = new Set(
      leaves.flatMap(({ path }) => [path, rowPathOf(path)]),
    );
    assert.deepStrictEqual(
      [
        "if (path === 'theme') return null;",
        'const k = "fonts.size";',
        'const pair = `colors.{light|dark}.focus`;',
        "import { foo } from './theme';",
        "import {\n  foo,\n} from 'theme';",
        "if (shape.kind === 'color') return null;",
      ].map((sample) => namedSettingPaths(sample, known)),
      [['theme'], ['fonts.size'], ['colors.{light|dark}.focus'], [], [], []],
    );
    assert.deepStrictEqual(
      sourceFiles
        .filter(
          (file) =>
            file.startsWith('tools/settings/page/') && /\.tsx?$/.test(file),
        )
        .flatMap((file) =>
          namedSettingPaths(read(file), known).map(
            (setting) => `${file}: ${setting}`,
          ),
        ),
      [],
    );
  });
});
