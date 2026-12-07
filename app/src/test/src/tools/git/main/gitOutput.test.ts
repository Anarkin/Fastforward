import * as assert from 'node:assert';
import { PassThrough } from 'node:stream';
import { suite, test, vi } from 'vitest';
import {
  GitOutput,
  StoppedReading,
} from '../../../../../tools/git/main/gitOutput';

suite('What a git prints', () => {
  test('reads what git prints up to a byte or by its count, however it is cut into chunks', async () => {
    const stream = new PassThrough();
    const output = new GitOutput(stream);
    stream.write('one\0tw');
    stream.write('o\0abc');
    stream.write('def');

    assert.strictEqual((await output.until(0)).toString(), 'one');
    assert.strictEqual((await output.until(0)).toString(), 'two');
    assert.strictEqual((await output.take(5)).toString(), 'abcde');
    stream.end();
    assert.strictEqual((await output.take(1)).toString(), 'f');
    await assert.rejects(output.take(1), /The git kept running stopped/);
  });

  test('hands on what git prints before a marker in parts, though the marker is cut across chunks, and stops reading when told to', async () => {
    const stream = new PassThrough();
    const output = new GitOutput(stream);
    const parts: string[] = [];
    stream.write('first part, ');
    stream.write('second part\n#MA');
    stream.write('RK#rest');

    assert.strictEqual((await output.peek(5)).toString(), 'first');
    await output.streamUntil(Buffer.from('\n#MARK#'), (part) => {
      parts.push(part.toString());
      return false;
    });
    assert.strictEqual(parts.join(''), 'first part, second part');
    assert.strictEqual((await output.take(4)).toString(), 'rest');

    stream.write('too much');
    await assert.rejects(
      output.streamUntil(Buffer.from('#END#'), () => true),
      StoppedReading,
    );
  });

  test('scans only newly appended chunks in until() and concatenates at most once when the delimiter arrives', async () => {
    const stream = new PassThrough();
    const output = new GitOutput(stream);
    const concat = vi.spyOn(Buffer, 'concat');
    try {
      const reading = output.until(0);
      for (let index = 0; index < 40; index++) {
        stream.write(`part-${index}-`);
        await Promise.resolve();
      }
      stream.write('end\0tail');
      const result = (await reading).toString();
      assert.ok(result.startsWith('part-0-'));
      assert.ok(result.endsWith('part-39-end'));
      assert.ok(
        concat.mock.calls.length <= 1,
        `Buffer.concat called ${concat.mock.calls.length} times`,
      );
      assert.strictEqual((await output.take(4)).toString(), 'tail');
    } finally {
      concat.mockRestore();
    }
  });
});
