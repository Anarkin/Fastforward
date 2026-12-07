import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { diffToHostDecoder } from '../../../../../tools/diff/shared/protocol';

const decode = (json: string) =>
  diffToHostDecoder.decode(JSON.parse(json)) !== undefined;

suite('Messages of the page of the diff', () => {
  test('takes as the layout of the diff only one of the layouts it has, as the page is not trusted to save any value into the settings', () => {
    assert.deepStrictEqual(
      [
        '{"type":"setDiffLayout","layout":"inline"}',
        '{"type":"setDiffLayout","layout":"sideBySide"}',
        '{"type":"setDiffLayout","layout":"diagonal"}',
        '{"type":"setDiffLayout","layout":1}',
        '{"type":"setDiffLayout"}',
      ].map(decode),
      [true, true, false, false, false],
    );
  });
});
