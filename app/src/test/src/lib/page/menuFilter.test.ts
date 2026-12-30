import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { plainFilter } from '../../../helpers/filters';
import { distinctItems, filteredItems } from '../../../../lib/page/menuFilter';

const labelsOf = (items: ReturnType<typeof filteredItems>) =>
  items.map((item) => ('separator' in item ? '-' : item.label));

const item = (label: string, identity?: string) => ({
  label,
  ...(identity !== undefined && { identity }),
});

suite('Menu filter', () => {
  test('keeps the first of the items that stand for the same thing, and every item that tells nothing it stands for, so a search lists a thing reached from two places once', () => {
    assert.deepStrictEqual(
      distinctItems([
        item('main', 'branch:main'),
        item('open'),
        item('main (in Local branches)', 'branch:main'),
        item('open'),
        item('main', 'tag:main'),
      ]).map((each) => ('separator' in each ? '-' : each.label)),
      ['main', 'open', 'open', 'main'],
    );
  });

  test('keeps the items whose label or keywords have every word of the filter, ignoring case, and drops the separators while filtering', () => {
    const items = [
      { label: 'Auto: TypeScript', keywords: 'ts typescript' },
      { separator: true as const },
      { label: 'JavaScript', keywords: 'js javascript' },
      { label: 'TypeScript', keywords: 'ts typescript' },
      { label: 'TSX', keywords: 'tsx' },
    ];

    assert.deepStrictEqual(labelsOf(filteredItems(items, plainFilter(''))), [
      'Auto: TypeScript',
      '-',
      'JavaScript',
      'TypeScript',
      'TSX',
    ]);
    assert.deepStrictEqual(labelsOf(filteredItems(items, plainFilter('TS'))), [
      'Auto: TypeScript',
      'TypeScript',
      'TSX',
    ]);
    assert.deepStrictEqual(
      labelsOf(filteredItems(items, plainFilter('type auto'))),
      ['Auto: TypeScript'],
    );
    assert.deepStrictEqual(
      labelsOf(filteredItems(items, plainFilter('java ts'))),
      [],
    );
  });

  test('folds the labels and the words as every filter of the app does, so a final sigma and letters composed or not match alike', () => {
    const items = [{ label: 'ΟΔΟΣ' }, { label: 'élan' }, { label: 'Other' }];

    assert.deepStrictEqual(
      labelsOf(filteredItems(items, plainFilter('οδοσ'))),
      ['ΟΔΟΣ'],
    );
    assert.deepStrictEqual(
      labelsOf(filteredItems(items, plainFilter('ÉLAN'))),
      ['élan'],
    );
  });

  test('keeps the items whose details have the words too, as a hash or a date before a label', () => {
    const items = [
      { label: 'docs: one', details: ['917d84c', '2026-10-12 01:44'] },
      { label: 'docs: two', details: ['fc4493e', '2026-10-10 11:38'] },
    ];
    assert.deepStrictEqual(
      labelsOf(filteredItems(items, plainFilter('fc44 docs'))),
      ['docs: two'],
    );
    assert.deepStrictEqual(
      labelsOf(filteredItems(items, plainFilter('2026-10-12'))),
      ['docs: one'],
    );
  });

  test('keeps the items whose trailing note matches the filter too', () => {
    const items = [
      { label: '1920 × 1080' },
      { label: '2560 × 1440', note: 'Larger than display' },
    ];
    assert.deepStrictEqual(
      labelsOf(filteredItems(items, plainFilter('larger'))),
      ['2560 × 1440'],
    );
  });
});
