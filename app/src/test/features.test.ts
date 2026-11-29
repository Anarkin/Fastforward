import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { appFolder } from './helpers/sourceGraph';

const folder = path.join(appFolder, '..', 'docs', 'features');

const lists = fs
  .readdirSync(folder)
  .filter((file) => /^FEATURES(?:-[A-Z]+)?\.md$/.test(file))
  .toSorted();

const linesOf = (file: string): string[] =>
  fs.readFileSync(path.join(folder, file), 'utf8').split('\n');

const cellsOf = (line: string): string[] => line.slice(2, -2).split(' | ');

const compact = (line: string): boolean =>
  /^\|(?: [^ |](?:[^|]*[^ |])? \|| {2}\|)+$/.test(line);

const plainColumns = [
  'Feature',
  'What it does',
  'Tier',
  'Fastforward',
  'Notes',
];

const columnsByFile: Readonly<Record<string, readonly string[]>> = {
  'FEATURES-GIT.md': [
    'Feature',
    'What it does',
    'Git command',
    'Tier',
    'Fastforward',
    'Notes',
  ],
  'FEATURES-TERMINAL.md': [
    'Feature',
    'What it does',
    'Sequence',
    'Tier',
    'Fastforward',
    'Notes',
  ],
};

const columnsOf = (file: string): readonly string[] =>
  columnsByFile[file] ?? plainColumns;

const rowsOf = (file: string): Record<string, string>[] => {
  const columns = columnsOf(file);
  return linesOf(file)
    .filter((line) => line.startsWith('| ') && !line.startsWith('| ---'))
    .map(cellsOf)
    .filter(([first]) => first !== 'Feature')
    .map((cells) =>
      Object.fromEntries(columns.map((name, at) => [name, cells[at] ?? ''])),
    );
};

suite('Feature lists', () => {
  test('keeps their tables compact, one space either side of each cell, between the comments that keep prettier off them, as prettier pads every cell to the widest of its column and more than doubles their size, which every session loads', () => {
    assert.deepStrictEqual(
      ['| a | b |', '| a |  |', '| a  | b |', '|a | b |', '| a | b|'].map(
        compact,
      ),
      [true, true, false, false, false],
    );
    assert.deepStrictEqual(
      lists.flatMap((file) => {
        const lines = linesOf(file);
        const start = lines.indexOf('<!-- prettier-ignore-start -->');
        const end = lines.indexOf('<!-- prettier-ignore-end -->');
        return lines.flatMap((line, at) =>
          line.startsWith('|') && (!compact(line) || at < start || at > end)
            ? [`${file}:${at + 1}`]
            : [],
        );
      }),
      [],
    );
  });

  test('gives every table the columns of its file, the git command or the sequence of the terminal beside what a feature does, and no column of keys, which F1 lists, a line of --- under its heading, and every row as many cells, a feature and what it does, a tier and a state of their legends', () => {
    const tiers = ['Core', 'Common', 'Advanced', 'Niche'];
    const states = ['✅ Yes', '🟡 Partial', '❌ No'];
    assert.deepStrictEqual(
      lists.flatMap((file) => {
        const columns = columnsOf(file);
        const lines = linesOf(file);
        return lines.flatMap((line, at) => {
          const cells = cellsOf(line);
          const wrong = !line.startsWith('| ')
            ? false
            : line.startsWith('| ---')
              ? cells.length !== columns.length ||
                cells.some((cell) => cell !== '---')
              : cells[0] === 'Feature'
                ? cells.join('|') !== columns.join('|') ||
                  !(lines[at + 1] ?? '').startsWith('| ---')
                : cells.length !== columns.length ||
                  (cells[0] ?? '') === '' ||
                  (cells[1] ?? '') === '' ||
                  !tiers.includes(cells[columns.indexOf('Tier')] ?? '') ||
                  !states.includes(cells[columns.indexOf('Fastforward')] ?? '');
          return wrong ? [`${file}:${at + 1}`] : [];
        });
      }),
      [],
    );
  });

  test('keeps every note within 100 characters, as the notes grew into paragraphs of what each feature does, which its tests say, until they were two thirds of the 168 KB every session loads', () => {
    assert.deepStrictEqual(
      lists.flatMap((file) =>
        rowsOf(file)
          .filter((row) => (row['Notes'] ?? '').trim().length > 100)
          .map((row) => `${file}: ${row['Feature'] ?? ''}`),
      ),
      [],
    );
  });
});
