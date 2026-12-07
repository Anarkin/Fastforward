import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  isRecord,
  isUnknownArray,
  ownPropertyOf,
  propertyOf,
} from '../../../../lib/shared/objects';

suite('Unknown object guards', () => {
  test('accepts plain and class objects as records and rejects null, primitives and arrays', () => {
    assert.strictEqual(isRecord({ a: 1 }), true);
    assert.strictEqual(isRecord(Object.create(null)), true);
    assert.strictEqual(isRecord(new Error('boom')), true);
    assert.strictEqual(isRecord(null), false);
    assert.strictEqual(isRecord(undefined), false);
    assert.strictEqual(isRecord([]), false);
    assert.strictEqual(isRecord('text'), false);
    assert.strictEqual(isRecord(42), false);
  });

  test('recognizes arrays without widening elements to any', () => {
    assert.strictEqual(isUnknownArray([]), true);
    assert.strictEqual(isUnknownArray([1, 'two']), true);
    assert.strictEqual(isUnknownArray({}), false);
    assert.strictEqual(isUnknownArray(null), false);
  });

  test('reads inherited properties with propertyOf and own-only properties with ownPropertyOf', () => {
    const proto = { inherited: 'from-proto' };
    const value: unknown = Object.assign(Object.create(proto), { own: 'here' });

    assert.strictEqual(propertyOf(value, 'own'), 'here');
    assert.strictEqual(propertyOf(value, 'inherited'), 'from-proto');
    assert.strictEqual(propertyOf(null, 'own'), undefined);
    assert.strictEqual(propertyOf(['item'], '0'), undefined);

    assert.strictEqual(ownPropertyOf(value, 'own'), 'here');
    assert.strictEqual(ownPropertyOf(value, 'inherited'), undefined);
    assert.strictEqual(ownPropertyOf({}, 'toString'), undefined);
    assert.strictEqual(ownPropertyOf({}, 'constructor'), undefined);
    assert.strictEqual(ownPropertyOf(null, 'own'), undefined);
  });
});
