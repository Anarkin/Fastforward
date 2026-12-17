import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  anyOf,
  bytes,
  count,
  decoderSchema,
  dictionary,
  filtered,
  flag,
  json,
  keyed,
  kinded,
  list,
  literal,
  maybe,
  never,
  oneOf,
  optional,
  present,
  record,
  tagged,
  text,
  typed,
  type Decoded,
  type Infer,
} from '../../../../lib/shared/schema';

const roundTrip = <T>(
  schema: {
    decode: (value: unknown) => T | undefined;
    encode: (value: T) => unknown;
  },
  value: T,
) => schema.decode(JSON.parse(JSON.stringify(schema.encode(value))));

suite('Schemas of what a view keeps', () => {
  test('takes text within its bound, and nothing else', () => {
    const name = text({ max: 5 });
    assert.deepStrictEqual(
      ['adam', 'adamus', 7, null, undefined].map(name.decode),
      ['adam', undefined, undefined, undefined, undefined],
    );
    assert.strictEqual(name.encode('adamus'), undefined);
    assert.strictEqual(text().decode('x'.repeat(10_000))?.length, 10_000);
  });

  test('takes counts in their range, whole when asked, as a share between 0 and 1 or a place in a list, and no number that is not finite', () => {
    const share = count({ min: 0, max: 1 });
    assert.deepStrictEqual(
      [0, 0.3, 1, 1.2, -0.1, Number.NaN, Infinity, '0.5'].map(share.decode),
      [0, 0.3, 1, undefined, undefined, undefined, undefined, undefined],
    );
    const place = count({ min: 0, integer: true });
    assert.deepStrictEqual([0, 12, 1.5, -1, 2 ** 60].map(place.decode), [
      0,
      12,
      undefined,
      undefined,
      undefined,
    ]);
    assert.strictEqual(count().decode(-12.5), -12.5);
    assert.strictEqual(share.encode(7), undefined);
  });

  test('takes flags and one of the values named, as the side or layout of a tab', () => {
    const layout = oneOf(['details', 'thumbnails']);
    assert.deepStrictEqual([true, false, 'true', 0].map(flag().decode), [
      true,
      false,
      undefined,
      undefined,
    ]);
    assert.deepStrictEqual(
      ['details', 'thumbnails', 'tiles', 1].map(layout.decode),
      ['details', 'thumbnails', undefined, undefined],
    );
  });

  test('takes a record whole only when each field it requires is well formed, dropping a field it may do without alone, and never a field never sent, as the password of a pack', () => {
    const pack = record({
      format: oneOf(['zip', '7z']),
      level: optional(count({ min: 0, max: 9, integer: true })),
      archive: optional(text()),
      password: never<string>(),
    });
    const packed: Infer<typeof pack> = {
      format: 'zip',
      level: 5,
      password: 'secret',
    };
    assert.deepStrictEqual(pack.encode(packed), { format: 'zip', level: 5 });
    assert.deepStrictEqual(roundTrip(pack, packed), {
      format: 'zip',
      level: 5,
    });
    assert.deepStrictEqual(
      pack.decode({ format: '7z', level: 12, archive: 3, password: 'x' }),
      { format: '7z' },
    );
    assert.deepStrictEqual(
      [{ level: 5 }, { format: 'rar' }, [], null, 'zip'].map(pack.decode),
      [undefined, undefined, undefined, undefined, undefined],
    );
    const inherited: unknown = Object.create({ format: 'zip' });
    assert.strictEqual(pack.decode(inherited), undefined);
  });

  test('takes a list item by item, dropping those that are not well formed and keeping the last ones within its bound, as the twenty places of a diff, or whole or not at all, as the marks of a side', () => {
    const places = list(count({ integer: true }), { max: 20 });
    const many = Array.from({ length: 30 }, (_, index) => index);
    assert.deepStrictEqual(places.decode([1, 'x', 2, 2.5]), [1, 2]);
    assert.deepStrictEqual(places.decode(many), many.slice(10));
    assert.deepStrictEqual(places.encode(many), many.slice(10));
    assert.strictEqual(places.decode({ length: 0 }), undefined);

    const marks = list(text(), { max: 5000, whole: true });
    const names = Array.from({ length: 5000 }, (_, index) => `${index}.txt`);
    assert.deepStrictEqual(marks.decode(names), names);
    assert.strictEqual(marks.decode([...names, 'one more']), undefined);
    assert.strictEqual(marks.encode([...names, 'one more']), undefined);
    assert.strictEqual(marks.decode(['a', 1]), undefined);
  });

  test('keeps a Map as its entries, dropping those that are not well formed', () => {
    const scrolls = keyed(text(), count({ min: 0 }));
    const kept = new Map([
      ['left', 40],
      ['right', 0],
    ]);
    assert.deepStrictEqual(scrolls.encode(kept), [
      ['left', 40],
      ['right', 0],
    ]);
    assert.deepStrictEqual(roundTrip(scrolls, kept), kept);
    assert.deepStrictEqual(
      scrolls.decode([['left', -1], 'x', ['right', 5], ['a', 1, 2]]),
      new Map([['right', 5]]),
    );
  });

  test('rejects unknown keys on a strict record including own __proto__ while honoring optional fields', () => {
    const exact = record(
      { name: text(), count: count(), label: optional(text()) },
      { strict: true },
    );
    assert.deepStrictEqual(exact.decode({ name: 'a', count: 1 }), {
      name: 'a',
      count: 1,
    });
    assert.deepStrictEqual(exact.decode({ name: 'a', count: 1, label: 'ok' }), {
      name: 'a',
      count: 1,
      label: 'ok',
    });
    assert.deepStrictEqual(
      exact.decode({ name: 'a', count: 1, label: undefined }),
      { name: 'a', count: 1 },
    );
    assert.strictEqual(
      exact.decode({ name: 'a', count: 1, label: 123 }),
      undefined,
    );
    assert.strictEqual(
      exact.decode({ name: 'a', count: 1, extra: true }),
      undefined,
    );
    assert.strictEqual(
      exact.decode(JSON.parse('{"name":"a","count":1,"__proto__":1}')),
      undefined,
    );
  });

  test('validates every value and key of a dictionary and rejects prototype keys on decode and encode', () => {
    const colors = dictionary(text({ max: 10 }), {
      keys: (key) => /^[a-z0-9-]+$/i.test(key),
    });
    assert.deepStrictEqual(colors.decode({ light: '#fff', dark: '#000' }), {
      light: '#fff',
      dark: '#000',
    });
    assert.deepStrictEqual(roundTrip(colors, { light: '#fff', dark: '#000' }), {
      light: '#fff',
      dark: '#000',
    });
    assert.strictEqual(colors.decode({ light: '#fff', bad: 12 }), undefined);
    assert.strictEqual(colors.decode({ light: 'way-too-long' }), undefined);
    assert.strictEqual(colors.decode({ 'bad; key': '#fff' }), undefined);
    assert.strictEqual(colors.decode(['#fff']), undefined);
    for (const key of ['__proto__', 'constructor', 'prototype']) {
      assert.strictEqual(
        colors.decode(JSON.parse(`{"${key}":"#fff"}`)),
        undefined,
        key,
      );
      assert.strictEqual(
        colors.encode(Object.fromEntries([[key, '#fff']])),
        undefined,
        key,
      );
    }
    assert.strictEqual(colors.encode({ light: 'way-too-long' }), undefined);
    assert.strictEqual(colors.encode({ 'bad; key': '#fff' }), undefined);
  });

  test('validates literals, filtered schemas, present values, byte arrays, and minimum list lengths', () => {
    const yes = literal(true);
    assert.deepStrictEqual([true, false, 'true'].map(yes.decode), [
      true,
      undefined,
      undefined,
    ]);
    assert.strictEqual(yes.encode(true), true);

    const nonEmpty = filtered(text({ max: 4 }), (value) => value.length > 0);
    assert.deepStrictEqual(['', 'ok', 'long!', 1].map(nonEmpty.decode), [
      undefined,
      'ok',
      undefined,
      undefined,
    ]);
    assert.strictEqual(nonEmpty.encode(''), undefined);
    assert.strictEqual(nonEmpty.encode('ok'), 'ok');

    const anyValue = present();
    const token = { nested: [1] };
    assert.strictEqual(anyValue.decode(token), token);
    assert.strictEqual(anyValue.decode(null), null);
    assert.strictEqual(anyValue.decode(undefined), undefined);

    const raw = new Uint8Array([1, 2, 3]);
    assert.strictEqual(bytes().decode(raw), raw);
    assert.strictEqual(bytes().decode([1, 2, 3]), undefined);
    const backing = new ArrayBuffer(1024);
    new Uint8Array(backing).set([9, 8, 7], 16);
    const subView = new Uint8Array(backing, 16, 3);
    const compacted = bytes().decode(subView);
    assert.deepStrictEqual(compacted, new Uint8Array([9, 8, 7]));
    assert.strictEqual(compacted?.buffer.byteLength, 3);

    const anyJson = json();
    assert.deepStrictEqual(
      anyJson.decode({ ok: [1, 'two', true, null, { nested: false }] }),
      { ok: [1, 'two', true, null, { nested: false }] },
    );
    const cyclic: Record<string, unknown> = {};
    cyclic.self = cyclic;
    assert.strictEqual(anyJson.decode(cyclic), undefined);
    let dag: unknown = [1];
    for (let depth = 0; depth < 40; depth += 1) {
      dag = [dag, dag];
    }
    assert.strictEqual(anyJson.decode(dag), undefined);
    const sparse: unknown[] = [];
    sparse.length = 100;
    sparse[0] = 1;
    assert.strictEqual(anyJson.decode(sparse), undefined);
    assert.strictEqual(anyJson.decode(new Date()), undefined);
    assert.strictEqual(anyJson.decode(/abc/), undefined);
    assert.strictEqual(anyJson.decode(new Map()), undefined);
    assert.strictEqual(anyJson.decode(Number.NaN), undefined);

    const atLeastTwo = list(text(), { min: 2, max: 3, whole: true });
    assert.strictEqual(atLeastTwo.decode(['a']), undefined);
    assert.deepStrictEqual(atLeastTwo.decode(['a', 'b']), ['a', 'b']);
    assert.strictEqual(atLeastTwo.decode(['a', 'b', 'c', 'd']), undefined);
    assert.strictEqual(atLeastTwo.encode(['a']), undefined);
    assert.deepStrictEqual(atLeastTwo.encode(['a', 'b']), ['a', 'b']);
  });

  test('dispatches discriminated unions by tag, combines decoders with anyOf, rejects malformed optional fields, and guards against duplicate tags', () => {
    const inner = tagged(
      'kind',
      kinded('a', { count: count({ min: 0, integer: true }) }),
      kinded('b', { note: optional(text()) }),
    );
    const messages = anyOf(
      tagged(
        'type',
        typed('ping', {}),
        typed('save', {
          name: text(),
          force: optional(literal(true)),
          cursor: maybe(count({ min: 0, integer: true })),
          payload: decoderSchema(inner),
        }),
      ),
      tagged('type', typed('extra', { raw: present() })),
    );
    type Message = Decoded<typeof messages>;

    const ping: Message | undefined = messages.decode({ type: 'ping' });
    assert.deepStrictEqual(ping, { type: 'ping' });
    assert.deepStrictEqual(
      messages.decode({
        type: 'save',
        name: 'a.ts',
        cursor: undefined,
        payload: { kind: 'a', count: 3 },
        ignoredExtra: 'stripped',
      }),
      { type: 'save', name: 'a.ts', payload: { kind: 'a', count: 3 } },
    );
    assert.deepStrictEqual(
      messages.decode({
        type: 'save',
        name: 'a.ts',
        force: true,
        cursor: 2,
        payload: { kind: 'b', note: 'hi' },
      }),
      {
        type: 'save',
        name: 'a.ts',
        force: true,
        cursor: 2,
        payload: { kind: 'b', note: 'hi' },
      },
    );
    assert.deepStrictEqual(messages.decode({ type: 'extra', raw: { x: 1 } }), {
      type: 'extra',
      raw: { x: 1 },
    });
    for (const invalid of [
      null,
      [],
      { type: 'unknown' },
      { type: 'save', name: 'a.ts', force: false, payload: { kind: 'b' } },
      { type: 'save', name: 'a.ts', cursor: -1, payload: { kind: 'b' } },
      { type: 'save', name: 'a.ts', cursor: null, payload: { kind: 'b' } },
      { type: 'save', name: 'a.ts', payload: { kind: 'b', note: 9 } },
      { type: 'extra' },
      Object.create({ type: 'ping' }),
    ]) {
      assert.strictEqual(messages.decode(invalid), undefined);
    }

    assert.throws(
      () => tagged('type', typed('same', {}), typed('same', { x: flag() })),
      /Duplicate type: same/,
    );
  });
});
