import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { isWellFormed } from '../../../../../tools/diff/main/messageChecks';
import type { DiffToHost } from '../../../../../tools/diff/shared/protocol';

const forged = (json: string): DiffToHost => JSON.parse(json);

suite('Messages of the page of the diff', () => {
  test('takes as the layout of the diff only one of the layouts it has, as the page is not trusted to save any value into the settings', () => {
    assert.deepStrictEqual(
      [
        '{"type":"setDiffLayout","layout":"inline"}',
        '{"type":"setDiffLayout","layout":"sideBySide"}',
        '{"type":"setDiffLayout","layout":"diagonal"}',
        '{"type":"setDiffLayout","layout":1}',
        '{"type":"setDiffLayout"}',
      ].map((json) => isWellFormed(forged(json))),
      [true, true, false, false, false],
    );
  });
});
