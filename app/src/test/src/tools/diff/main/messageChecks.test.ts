import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { diffToHostDecoder } from '../../../../../tools/diff/shared/protocol';

const decode = (json: string) =>
  diffToHostDecoder.decode(JSON.parse(json)) !== undefined;

const textReq = (path: string, side: 'old' | 'new') => ({
  path,
  side,
  blob: '1',
});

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

  test('caps loadTexts requests while allowing duplicate entries before side deduplication', () => {
    assert.strictEqual(
      diffToHostDecoder.decode({
        type: 'loadTexts',
        tab: '1',
        requests: [
          textReq('a.txt', 'old'),
          textReq('a.txt', 'old'),
          textReq('a.txt', 'new'),
        ],
      }) !== undefined,
      true,
    );
    assert.strictEqual(
      diffToHostDecoder.decode({
        type: 'loadTexts',
        tab: '1',
        requests: Array.from({ length: 17 }, (_, index) =>
          textReq(`${index}.txt`, 'new'),
        ),
      }),
      undefined,
    );
  });
});
