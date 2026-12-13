import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { toolOrder } from '../shell/shared/tools';
import { appFolder } from './helpers/sourceGraph';

const root = path.join(appFolder, '..');

const relative = (file: string): string =>
  path.relative(root, file).split(path.sep).join('/');

const linksOf = (text: string): string[] =>
  Array.from(
    text.matchAll(/(?<!`)\[([\w./-]+)\]\(\1\)(?!`)/g),
    ([, linked = '']) => linked,
  );

function reachedFrom(start: string): { reached: string[]; missing: string[] } {
  const reached = new Set<string>();
  const missing: string[] = [];
  const pending = [path.join(root, start)];
  for (let file = pending.pop(); file !== undefined; file = pending.pop()) {
    if (reached.has(relative(file))) {
      continue;
    }
    if (!fs.existsSync(file)) {
      missing.push(relative(file));
      continue;
    }
    reached.add(relative(file));
    if (file.endsWith('.md')) {
      pending.push(
        ...linksOf(fs.readFileSync(file, 'utf8')).map((linked) =>
          path.join(path.dirname(file), linked),
        ),
      );
    }
  }
  return { reached: [...reached], missing };
}

suite('Docs', () => {
  test('lists every doc in AGENTS.md, each Markdown file at the root or under docs linked from AGENTS.md with its path as its label, and links no file that is not there, as a doc left out of AGENTS.md is read by no session', () => {
    assert.deepStrictEqual(
      [
        '[a.md](a.md)',
        '- [LICENSE](LICENSE)',
        '- [README.md](README.md)',
        '| [docs/FEATURES.md](docs/FEATURES.md) | App |',
        '[wrong](a.md)',
        '`[b.md](b.md)`',
      ].map(linksOf),
      [['a.md'], ['LICENSE'], ['README.md'], ['docs/FEATURES.md'], [], []],
    );
    const { reached, missing } = reachedFrom('AGENTS.md');
    const rootDocs = fs
      .readdirSync(root, { withFileTypes: true })
      .filter((entry) => entry.isFile() && entry.name.endsWith('.md'))
      .map((entry) => entry.name);
    const docs = [
      ...rootDocs,
      ...fs
        .readdirSync(path.join(root, 'docs'), {
          recursive: true,
          encoding: 'utf8',
        })
        .filter((file) => file.endsWith('.md'))
        .map((file) => relative(path.join(root, 'docs', file))),
    ];
    assert.deepStrictEqual(
      {
        missing,
        unreached: docs.filter((file) => !reached.includes(file)),
      },
      { missing: [], unreached: [] },
    );
  });
});

const folder = path.join(appFolder, '..', 'docs');
const featuresFile = 'FEATURES.md';

const featureLines = (): string[] =>
  fs.readFileSync(path.join(folder, featuresFile), 'utf8').split('\n');

const stateOrder = ['✅', '🟡', '❌'] as const;

interface FeatureItem {
  readonly section: string;
  readonly subgroup: string;
  readonly name: string;
  readonly note: string;
}

const parseFeatureItem = (
  item: string,
): { readonly name: string; readonly note: string } | undefined => {
  const parts = item.split(' — ');
  if (parts.length > 2) {
    return undefined;
  }
  const name = parts[0] ?? '';
  const note = parts[1];
  if (name === '' || name.trim() !== name || name.includes('—')) {
    return undefined;
  }
  if (
    note !== undefined &&
    (note === '' || note.trim() !== note || note.includes('—'))
  ) {
    return undefined;
  }
  return { name, note: note ?? '' };
};

function parseFeatures(lines: readonly string[]): {
  readonly sections: string[];
  readonly items: FeatureItem[];
  readonly errors: string[];
} {
  const sections: string[] = [];
  const items: FeatureItem[] = [];
  const errors: string[] = [];
  let inBody = false;
  let section = '';
  let sectionLine = 0;
  let sectionHasSubgroups = false;
  let subgroup = '';
  let subgroupLine = 0;
  let subgroupHasStates = false;
  let lastState = -1;

  const closeSubgroup = () => {
    if (subgroup !== '' && !subgroupHasStates) {
      errors.push(`${featuresFile}:${subgroupLine} empty subgroup`);
    }
  };

  const closeSection = () => {
    closeSubgroup();
    if (section !== '' && !sectionHasSubgroups) {
      errors.push(`${featuresFile}:${sectionLine} empty section`);
    }
  };

  for (let at = 0; at < lines.length; at++) {
    const line = lines[at] ?? '';
    const number = at + 1;
    if (line.startsWith('## ')) {
      closeSection();
      inBody = true;
      subgroup = '';
      subgroupHasStates = false;
      lastState = -1;
      const title = line.slice(3);
      if (title === '' || title.trim() !== title) {
        section = '';
        sectionHasSubgroups = false;
        errors.push(`${featuresFile}:${number}`);
        continue;
      }
      section = title;
      sectionLine = number;
      sectionHasSubgroups = false;
      sections.push(title);
      continue;
    }
    if (!inBody) {
      continue;
    }
    if (line.startsWith('### ')) {
      closeSubgroup();
      lastState = -1;
      subgroupHasStates = false;
      const title = line.slice(4);
      if (section !== '') {
        sectionHasSubgroups = true;
      }
      if (section === '' || title === '' || title.trim() !== title) {
        subgroup = '';
        errors.push(`${featuresFile}:${number}`);
        continue;
      }
      subgroup = title;
      subgroupLine = number;
      continue;
    }
    if (line === '') {
      continue;
    }
    const stateIndex = stateOrder.findIndex((state) =>
      line.startsWith(`- ${state} `),
    );
    if (subgroup === '' || stateIndex === -1) {
      errors.push(`${featuresFile}:${number}`);
      continue;
    }
    const outOfOrder = stateIndex < lastState;
    if (!outOfOrder) {
      lastState = stateIndex;
    }
    subgroupHasStates = true;
    const prefix = `- ${stateOrder[stateIndex] ?? ''} `;
    const parsed = parseFeatureItem(line.slice(prefix.length));
    if (outOfOrder || !parsed) {
      errors.push(`${featuresFile}:${number}`);
    }
    if (parsed) {
      items.push({ section, subgroup, ...parsed });
    }
  }
  closeSection();
  return { sections, items, errors };
}

suite('Feature list', () => {
  test('lists one bullet per feature under each subgroup in ✅, 🟡, ❌ order, with an optional note after an em dash, covering App, Text and every tool, and rejects malformed headings, stray lines, or out-of-order states', () => {
    assert.deepStrictEqual(
      [
        'Tabs',
        'Full screen — macOS only',
        'Case, whole words, regular expressions — toggles only',
        'Tabs —',
        '— note',
        'Tabs—note',
        'Tabs —note',
        'Tabs— note',
        'Tabs — ',
        ' — note',
        'Tabs — a — b',
        ' Tabs',
        'Tabs ',
        '',
      ].map(parseFeatureItem),
      [
        { name: 'Tabs', note: '' },
        { name: 'Full screen', note: 'macOS only' },
        {
          name: 'Case, whole words, regular expressions',
          note: 'toggles only',
        },
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
        undefined,
      ],
    );
    assert.deepStrictEqual(
      parseFeatures([
        '# FEATURES',
        '',
        'Intro',
        '',
        '## App',
        '',
        '### Tabs',
        '',
        '- ✅ One',
        '- 🟡 Two — partial',
        '- ❌ Three',
      ]),
      {
        sections: ['App'],
        items: [
          { section: 'App', subgroup: 'Tabs', name: 'One', note: '' },
          { section: 'App', subgroup: 'Tabs', name: 'Two', note: 'partial' },
          { section: 'App', subgroup: 'Tabs', name: 'Three', note: '' },
        ],
        errors: [],
      },
    );
    assert.deepStrictEqual(
      parseFeatures([
        '## App',
        '### Order',
        '- ❌ A',
        '- ✅ B',
        '- 🟡 C',
        '- ✅ Bad —',
        '### EmptySub',
        '### Stray',
        '- ✅ Ok',
        'plain text',
        '| a | b |',
        '#### Too deep',
        '## EmptySec',
        '## ',
        '- ✅ AfterBlank',
        '### SubUnderBlank',
        '## Trailing ',
        '### ',
        '### BadSub ',
        '## NoSub',
        '- ✅ BeforeSub',
      ]).errors,
      [
        'FEATURES.md:4',
        'FEATURES.md:5',
        'FEATURES.md:6',
        'FEATURES.md:7 empty subgroup',
        'FEATURES.md:10',
        'FEATURES.md:11',
        'FEATURES.md:12',
        'FEATURES.md:13 empty section',
        'FEATURES.md:14',
        'FEATURES.md:15',
        'FEATURES.md:16',
        'FEATURES.md:17',
        'FEATURES.md:18',
        'FEATURES.md:19',
        'FEATURES.md:21',
        'FEATURES.md:20 empty section',
      ],
    );
    const { sections, items, errors } = parseFeatures(featureLines());
    assert.ok(items.length > 0);
    assert.deepStrictEqual(errors, []);
    assert.deepStrictEqual(
      sections.map((name) => name.toLowerCase()),
      ['app', 'text', ...toolOrder],
    );
    const index = featureLines().find((line) => line.startsWith('[App](#app)'));
    assert.deepStrictEqual(
      [...(index ?? '').matchAll(/\]\(#([a-z]+)\)/g)].map(([, id]) => id),
      ['app', 'text', ...toolOrder],
    );
  });

  test('describes the tools in ARCHITECTURE.md in the order of the tools of the app, as the shortcuts and the feature list do', () => {
    const headings = fs
      .readFileSync(path.join(folder, 'ARCHITECTURE.md'), 'utf8')
      .split('\n')
      .flatMap((line) =>
        line.startsWith('### ') ? [line.slice(4).trim().toLowerCase()] : [],
      );
    const described = headings.filter((heading) =>
      toolOrder.some((tool) => tool === heading),
    );
    assert.ok(described.length > 0);
    assert.deepStrictEqual(
      described,
      toolOrder.filter((tool) => described.includes(tool)),
    );
  });

  test('keeps every note within 100 characters, as the notes grew into paragraphs of what each feature does, which its tests say, until they were two thirds of the 168 KB every session loaded', () => {
    const { items } = parseFeatures(featureLines());
    assert.ok(items.length > 0);
    assert.deepStrictEqual(
      items
        .filter(({ note }) => note.length > 100)
        .map(
          ({ section, subgroup, name }) => `${section} / ${subgroup}: ${name}`,
        ),
      [],
    );
  });
});
