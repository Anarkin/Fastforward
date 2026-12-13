import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  count,
  dictionary,
  filtered,
  flag,
  list,
  oneOf,
  optional,
  present,
  record,
  shaped,
  text,
} from '../../../../lib/shared/schema';
import { blankOf, leavesOf } from '../../../../lib/shared/shapes';

const rule = record({
  name: filtered(text(), (value) => value !== ''),
  ending: oneOf(['lf', 'crlf']),
  digits: count({ min: 1, max: 8 }),
  note: optional(text()),
});

const settings = record({
  on: flag(),
  look: record({
    size: count({ min: 2 }),
    palette: dictionary(shaped(text(), { kind: 'color' })),
  }),
  rules: list(rule),
});

suite('Shapes', () => {
  test('come from the schemas themselves, with their bounds, choices and optional fields', () => {
    assert.deepStrictEqual(settings.shape, {
      kind: 'record',
      optional: [],
      fields: {
        on: { kind: 'flag' },
        look: {
          kind: 'record',
          optional: [],
          fields: {
            size: { kind: 'number', min: 2 },
            palette: { kind: 'dictionary', item: { kind: 'color' } },
          },
        },
        rules: {
          kind: 'list',
          item: {
            kind: 'record',
            optional: ['note'],
            fields: {
              name: { kind: 'text' },
              ending: { kind: 'choice', choices: ['lf', 'crlf'] },
              digits: { kind: 'number', min: 1, max: 8 },
              note: { kind: 'text' },
            },
          },
        },
      },
    });
  });

  test('tell nothing of a record or a list holding what no shape tells', () => {
    assert.strictEqual(record({ any: present() }).shape, undefined);
    assert.strictEqual(list(present()).shape, undefined);
  });

  test('find each value to edit, those of a dictionary by its keys, a list as one', () => {
    assert.ok(settings.shape);
    assert.deepStrictEqual(
      leavesOf(settings.shape, {
        look: { palette: { ink: '#000', paper: '#fff' } },
      }).map(({ keys, shape }) => [keys.join('.'), shape.kind]),
      [
        ['on', 'flag'],
        ['look.size', 'number'],
        ['look.palette.ink', 'color'],
        ['look.palette.paper', 'color'],
        ['rules', 'list'],
      ],
    );
  });

  test('make a blank item within its bounds, leaving out what is optional', () => {
    assert.deepStrictEqual(rule.shape && blankOf(rule.shape), {
      name: '',
      ending: 'lf',
      digits: 1,
    });
    assert.deepStrictEqual(
      blankOf({ kind: 'list', length: 2, item: { kind: 'number', min: 3 } }),
      [3, 3],
    );
    assert.deepStrictEqual(
      blankOf({
        kind: 'either',
        choices: ['all'],
        otherwise: { kind: 'list', item: { kind: 'text' } },
      }),
      [],
    );
  });
});
