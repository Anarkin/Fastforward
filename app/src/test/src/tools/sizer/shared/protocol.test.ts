import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { sizerToHostDecoder } from '../../../../../tools/sizer/shared/protocol';

suite('sizer protocol', () => {
  test('decodes valid messages and rejects malformed ones', () => {
    assert.deepStrictEqual(sizerToHostDecoder.decode({ type: 'ready' }), {
      type: 'ready',
    });
    assert.deepStrictEqual(
      sizerToHostDecoder.decode({ type: 'choose', index: 3 }),
      { type: 'choose', index: 3 },
    );
    assert.deepStrictEqual(
      sizerToHostDecoder.decode({ type: 'setUnit', unit: 'physical' }),
      { type: 'setUnit', unit: 'physical' },
    );
    assert.deepStrictEqual(
      sizerToHostDecoder.decode({ type: 'setUnit', unit: 'logical' }),
      { type: 'setUnit', unit: 'logical' },
    );
    assert.deepStrictEqual(sizerToHostDecoder.decode({ type: 'cancel' }), {
      type: 'cancel',
    });
    assert.deepStrictEqual(
      sizerToHostDecoder.decode({ type: 'measured', width: 260, height: 340 }),
      { type: 'measured', width: 260, height: 340 },
    );
    assert.strictEqual(
      sizerToHostDecoder.decode({ type: 'setUnit', unit: 'css' }),
      undefined,
    );
    assert.strictEqual(
      sizerToHostDecoder.decode({ type: 'setUnit' }),
      undefined,
    );
    assert.strictEqual(
      sizerToHostDecoder.decode({ type: 'choose', index: -1 }),
      undefined,
    );
    assert.strictEqual(
      sizerToHostDecoder.decode({ type: 'choose', index: 1.5 }),
      undefined,
    );
    assert.strictEqual(
      sizerToHostDecoder.decode({ type: 'measured', width: 0, height: 20 }),
      undefined,
    );
    assert.strictEqual(sizerToHostDecoder.decode({ type: 'other' }), undefined);
  });
});
