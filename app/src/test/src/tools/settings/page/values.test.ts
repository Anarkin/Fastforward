import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { RecordShape } from '../../../../../lib/shared/shapes';
import {
  colorsIn,
  filled,
  flatFields,
  fullSummaryOf,
  isPair,
  summaryOf,
  typedValue,
  withBlank,
  withDeepField,
  withoutExpanded,
} from '../../../../../tools/settings/page/values';

const preset: RecordShape = {
  kind: 'record',
  optional: ['find', 'options'],
  fields: {
    name: { kind: 'text' },
    find: { kind: 'text' },
    options: {
      kind: 'record',
      optional: [],
      fields: { whole: { kind: 'flag' }, regex: { kind: 'flag' } },
    },
  },
};

suite('Values of the settings page', () => {
  test('take what is typed as a number only where it is one, leaving the rest as text to be refused with a reason, and a blank field that may be left out as left out', () => {
    const number = { kind: 'number' } as const;
    assert.deepStrictEqual(
      ['12', ' 1.5 ', '-3', '.5', '1e3', '0x10', 'wide', ''].map((text) =>
        typedValue(number, text, false),
      ),
      [12, 1.5, -3, 0.5, '1e3', '0x10', 'wide', ''],
    );
    assert.strictEqual(typedValue(number, ' ', true), undefined);
    assert.strictEqual(typedValue({ kind: 'text' }, '12', false), '12');
  });

  test('hold a blank row added to a list of texts apart from an empty text, so it is left out until it is filled in', () => {
    const list = { kind: 'list', item: { kind: 'text' } } as const;
    const added = withBlank(['', 'a'], list);
    assert.deepStrictEqual(added, ['', 'a', null]);
    assert.deepStrictEqual(filled(added), ['', 'a']);
    assert.deepStrictEqual(filled({ list: [null], on: true }), {
      list: [],
      on: true,
    });
    assert.deepStrictEqual(
      withBlank(undefined, { kind: 'list', item: preset }),
      [{ name: '' }],
    );
  });

  test('change a field within a field, filling in the fields beside it where none of them is there yet, and drop a field left out', () => {
    assert.deepStrictEqual(
      flatFields(preset).map(({ keys }) => keys.join('.')),
      ['name', 'find', 'options.whole', 'options.regex'],
    );
    assert.deepStrictEqual(
      withDeepField(preset, { name: 'a' }, ['options', 'regex'], true),
      { name: 'a', options: { whole: false, regex: true } },
    );
    assert.deepStrictEqual(
      withDeepField(preset, { name: 'a', find: 'b' }, ['find'], undefined),
      { name: 'a' },
    );
  });

  test('keep the items after one removed expanded as they were', () => {
    assert.deepStrictEqual(
      withoutExpanded(['x[0]', 'x[1]', 'x[2]', 'y[2]'], 'x', 1),
      ['x[0]', 'x[1]', 'y[2]'],
    );
  });

  test('sum up an item by its first field, a long list by its first few', () => {
    assert.strictEqual(summaryOf(preset, { name: 'Photos' }), 'Photos');
    const rule: RecordShape = {
      kind: 'record',
      optional: [],
      fields: {
        extensions: {
          kind: 'either',
          choices: ['all'],
          otherwise: { kind: 'list', item: { kind: 'text' } },
        },
      },
    };
    assert.deepStrictEqual(
      [['a', 'b', 'c', 'd', 'e', 'f'], 'all', []].map((extensions) =>
        summaryOf(rule, { extensions }),
      ),
      ['a, b, c, d, e, …', 'all', ''],
    );
    assert.deepStrictEqual(
      [['a', 'b', 'c', 'd', 'e', 'f'], 'all', []].map((extensions) =>
        fullSummaryOf(rule, { extensions }),
      ),
      ['a, b, c, d, e, f', 'all', ''],
    );
  });

  test('take an object of a light and a dark side for a pair, kept as one field, and find every color in an item', () => {
    const pair: RecordShape = {
      kind: 'record',
      optional: [],
      fields: { light: { kind: 'color' }, dark: { kind: 'color' } },
    };
    const rule: RecordShape = {
      kind: 'record',
      optional: [],
      fields: { name: { kind: 'text' }, colors: pair, ink: { kind: 'color' } },
    };
    assert.deepStrictEqual([pair, rule, preset].map(isPair), [
      true,
      false,
      false,
    ]);
    assert.deepStrictEqual(
      flatFields(rule).map(({ keys }) => keys.join('.')),
      ['name', 'colors', 'ink'],
    );
    assert.deepStrictEqual(
      colorsIn(rule).map((keys) => keys.join('.')),
      ['colors.light', 'colors.dark', 'ink'],
    );
    assert.deepStrictEqual(colorsIn(preset), []);
  });
});
