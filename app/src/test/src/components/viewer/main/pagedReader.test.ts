import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  answerBufferRead,
  findInBuffer,
  inspectBuffer,
} from '../../../../../components/viewer/main/pagedReader';
import type { PagedToWebview } from '../../../../../components/viewer/shared/protocol';
import { inThread } from '../../../../../lib/main/patternSearch';

suite('In-memory paged buffer reader', () => {
  test('inspects text, binary, BOM, and fallback encodings', () => {
    const utf8 = inspectBuffer(Buffer.from('hello\nworld', 'utf8'));
    assert.strictEqual(utf8.binary, false);
    assert.strictEqual(utf8.detected, undefined);
    assert.strictEqual(utf8.size, 11);

    const utf16 = inspectBuffer(
      Buffer.concat([Buffer.from([0xff, 0xfe]), Buffer.from('hi', 'utf16le')]),
    );
    assert.strictEqual(utf16.binary, false);
    assert.strictEqual(utf16.detected, 'utf-16le');

    const bomlessUtf16 = inspectBuffer(Buffer.from('hello world', 'utf16le'));
    assert.strictEqual(bomlessUtf16.binary, false);
    assert.strictEqual(bomlessUtf16.detected, 'utf-16le');

    const binary = inspectBuffer(Buffer.from([0x00, 0x01, 0x02, 0x89, 0x50]));
    assert.strictEqual(binary.binary, true);

    const latin = inspectBuffer(Buffer.from([0xe9]), 'windows-1252');
    assert.strictEqual(latin.binary, false);
    assert.strictEqual(latin.detected, 'windows-1252');
  });

  test('answers readBytes, readText, readLineStarts, and readRows requests', async () => {
    const bytes = Buffer.from('alpha\nbeta\ngamma', 'utf8');

    const slice = await answerBufferRead('t1', bytes, {
      type: 'readBytes',
      tab: 't1',
      request: 1,
      start: 6,
      length: 4,
    });
    assert.deepStrictEqual(slice, {
      type: 'bytes',
      tab: 't1',
      request: 1,
      start: 6,
      data: [...Buffer.from('beta', 'utf8')],
    });

    const whole = await answerBufferRead('t1', bytes, {
      type: 'readText',
      tab: 't1',
      encoding: 'utf-8',
      request: 2,
    });
    assert.deepStrictEqual(whole, {
      type: 'text',
      tab: 't1',
      request: 2,
      text: 'alpha\nbeta\ngamma',
    });

    const starts = await answerBufferRead('t1', bytes, {
      type: 'readLineStarts',
      tab: 't1',
      encoding: 'utf-8',
      request: 3,
    });
    assert.deepStrictEqual(starts, {
      type: 'lineStarts',
      tab: 't1',
      request: 3,
      size: bytes.length,
      starts: [0, 6, 11],
    });

    const rows = await answerBufferRead('t1', bytes, {
      type: 'readRows',
      tab: 't1',
      encoding: 'utf-8',
      request: 4,
      anchor: 6,
      exact: true,
      before: 1,
      after: 2,
      least: 1,
    });
    assert.ok(rows !== undefined && rows.type === 'rows');
    assert.deepStrictEqual(
      rows.rows.map((r) => r.text),
      ['alpha', 'beta', 'gamma'],
    );
    assert.strictEqual(rows.anchorIndex, 1);
  });

  test('finds literal and regex matches in buffers and respects AbortSignal', async () => {
    const bytes = Buffer.from('One two TWO three', 'utf8');
    const replies: PagedToWebview[] = [];
    await findInBuffer(
      't1',
      bytes,
      {
        type: 'findText',
        tab: 't1',
        encoding: 'utf-8',
        query: 'two',
        options: { caseSensitive: false, wholeWord: false, regex: false },
        request: 10,
      },
      new AbortController().signal,
      inThread,
      (msg) => replies.push(msg),
      () => undefined,
    );
    const done = replies.at(-1);
    assert.ok(done !== undefined && done.type === 'found');
    assert.strictEqual(done.done, true);
    assert.deepStrictEqual(done.matches, [
      { start: 4, end: 7 },
      { start: 8, end: 11 },
    ]);

    const regexReplies: PagedToWebview[] = [];
    await findInBuffer(
      't1',
      bytes,
      {
        type: 'findText',
        tab: 't1',
        encoding: 'utf-8',
        query: 'T\\w+',
        options: { caseSensitive: true, wholeWord: false, regex: true },
        request: 11,
      },
      new AbortController().signal,
      inThread,
      (msg) => regexReplies.push(msg),
      () => undefined,
    );
    const regexDone = regexReplies.at(-1);
    assert.ok(regexDone !== undefined && regexDone.type === 'found');
    assert.deepStrictEqual(regexDone.matches, [{ start: 8, end: 11 }]);

    const aborted = new AbortController();
    aborted.abort();
    const abortedReplies: PagedToWebview[] = [];
    await findInBuffer(
      't1',
      bytes,
      {
        type: 'findText',
        tab: 't1',
        encoding: 'utf-8',
        query: 'two',
        options: { caseSensitive: false, wholeWord: false, regex: false },
        request: 12,
      },
      aborted.signal,
      inThread,
      (msg) => abortedReplies.push(msg),
      () => undefined,
    );
    assert.strictEqual(abortedReplies.length, 0);
  });

  test('yields between chunks in findInBuffer and skips repeated word runs fast on wholeWord search', async () => {
    const repeated = Buffer.from('a'.repeat(4 * 1024 * 1024), 'utf8');
    const started = Date.now();
    const replies: PagedToWebview[] = [];
    await findInBuffer(
      't1',
      repeated,
      {
        type: 'findText',
        tab: 't1',
        encoding: 'utf-8',
        query: 'a'.repeat(500),
        options: { caseSensitive: false, wholeWord: true, regex: false },
        request: 20,
      },
      new AbortController().signal,
      inThread,
      (msg) => replies.push(msg),
      () => undefined,
    );
    assert.ok(Date.now() - started < 1500, 'wholeWord scan stayed fast');
    const last = replies.at(-1);
    assert.ok(last !== undefined && last.type === 'found');
    assert.deepStrictEqual(last.matches, []);

    const big = Buffer.from('ab '.repeat(1_200_000), 'utf8');
    const controller = new AbortController();
    let timerRan = false;
    setImmediate(() => {
      timerRan = true;
      controller.abort();
    });
    const abortedReplies: PagedToWebview[] = [];
    await findInBuffer(
      't1',
      big,
      {
        type: 'findText',
        tab: 't1',
        encoding: 'utf-8',
        query: 'zz',
        options: { caseSensitive: false, wholeWord: false, regex: false },
        request: 21,
      },
      controller.signal,
      inThread,
      (msg) => abortedReplies.push(msg),
      () => undefined,
    );
    assert.strictEqual(timerRan, true);
    assert.strictEqual(abortedReplies.length, 0);
  });

  test('inspects up to 64 KiB for UTF-8 validity and returns authoritative lineStarts on readText when UTF-8 contains invalid bytes', async () => {
    const invalidPast8k = Buffer.concat([
      Buffer.alloc(10_000, 0x61),
      Buffer.from([0xe9]),
    ]);
    assert.strictEqual(
      inspectBuffer(invalidPast8k, 'windows-1252').detected,
      'windows-1252',
    );

    const badUtf8 = Buffer.concat([
      Buffer.from('// ', 'utf8'),
      Buffer.from([0x80]),
      Buffer.from('\nconst x = 1;\n', 'utf8'),
    ]);
    const reply = await answerBufferRead('t1', badUtf8, {
      type: 'readText',
      tab: 't1',
      encoding: 'utf-8',
      request: 30,
    });
    assert.deepStrictEqual(reply, {
      type: 'text',
      tab: 't1',
      request: 30,
      text: '// \ufffd\nconst x = 1;\n',
      lineStarts: [0, 5],
    });
  });
});
