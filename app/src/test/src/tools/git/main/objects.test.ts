import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  parseBatchObjects,
  parsedInfo,
} from '../../../../../tools/git/main/objects';

suite('Parsing git cat-file batch output', () => {
  test('treats submodule, missing, ambiguous, excluded, and malformed headers as missing', () => {
    for (const header of [
      'HEAD:sub submodule',
      'HEAD:dir with space/sub submodule',
      'HEAD:gone missing',
      'abc ambiguous',
      'abc excluded',
      'malformed',
      'a b ',
      'abc blob  100644',
      'abc blob 0x10 100644',
      'abc blob notanumber 100644',
      'abc blob -5 100644',
    ]) {
      assert.deepStrictEqual(parsedInfo(header), { kind: 'missing' }, header);
    }
    assert.deepStrictEqual(parsedInfo(`${'a'.repeat(40)} blob 5 100644`), {
      kind: 'found',
      id: 'a'.repeat(40),
      type: 'blob',
      size: 5,
      mode: '100644',
    });
  });

  test('stops cleanly on truncated headers or truncated bodies instead of wrapping or returning partial bytes', () => {
    const id = 'a'.repeat(40);
    assert.deepStrictEqual(
      parseBatchObjects(Buffer.from(`${id} blob 5 100644`), 2),
      [],
    );
    assert.deepStrictEqual(
      parseBatchObjects(Buffer.from(`${id} blob 10 100644\0short`), 2),
      [],
    );
    assert.deepStrictEqual(
      parseBatchObjects(Buffer.from(`${id} blob 5 100644\0hello`), 2),
      [],
    );
    assert.deepStrictEqual(
      parseBatchObjects(Buffer.from(`${id} blob  100644\0\0`), 2),
      [],
    );
    assert.deepStrictEqual(
      parseBatchObjects(
        Buffer.from(
          `${id} blob 5 100644\0hello\0HEAD:sub submodule\0${id} blob 3 100644\0bye\0`,
        ),
        3,
      ).map((each) =>
        each.kind === 'object' ? each.content.toString() : each.kind,
      ),
      ['hello', 'missing', 'bye'],
    );
  });
});
