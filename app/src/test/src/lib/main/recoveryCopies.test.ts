import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { recoveryCopies } from '../../../../lib/main/recoveryCopies';
import { fakeTimer } from '../../../helpers/fakeTimer';
import { removeFolder, tempFolder } from '../../../helpers/tempFolders';

let folder: string;
let copies: string;

beforeEach(() => {
  folder = tempFolder('recovery');
  copies = path.join(folder, 'recovery');
});

afterEach(() => {
  removeFolder(folder);
});

const kept = () =>
  fs.existsSync(copies) ? fs.readdirSync(copies).toSorted() : [];

suite('Copies of unsaved text to recover', () => {
  test('writes the copies of what is kept a moment after it changes, once for many changes, the newest of each, and removes a copy dropped', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const recovery = await recoveryCopies(copies, timer);
    let text = 'one';
    recovery.keep('editor 1', () => ({ text }));
    text = 'two';
    recovery.keep('editor 1', () => ({ text }));
    recovery.keep('canvas 2', () => ({ text: 'board' }));
    assert.deepStrictEqual(kept(), []);
    assert.strictEqual(waiting().length, 1);

    await fire();
    await recovery.flush();
    assert.deepStrictEqual(kept(), ['canvas%202.json', 'editor%201.json']);
    assert.deepStrictEqual(
      JSON.parse(fs.readFileSync(path.join(copies, 'editor%201.json'), 'utf8')),
      { text: 'two' },
    );

    recovery.drop('canvas 2');
    await recovery.flush();
    assert.deepStrictEqual(kept(), ['editor%201.json']);
  });

  test('gives the copies a run left, as after a crash, a shutdown or a quit with files not saved, to the next once each, writing at once what waits as the app quits, and keeping a copy not taken for the run after', async () => {
    const first = await recoveryCopies(copies, fakeTimer().timer);
    first.keep('editor 1', () => ({ text: 'left' }));
    first.keep('editor 2', () => ({ text: 'never shown' }));
    await first.flush();

    const next = await recoveryCopies(copies, fakeTimer().timer);
    assert.deepStrictEqual(next.peek('editor 1'), { text: 'left' });
    assert.deepStrictEqual(next.peek('editor 1'), { text: 'left' });
    assert.deepStrictEqual(next.take('editor 1'), { text: 'left' });
    assert.strictEqual(next.peek('editor 1'), undefined);
    assert.strictEqual(next.take('editor 1'), undefined);
    assert.strictEqual(next.peek('editor 3'), undefined);
    assert.strictEqual(next.take('editor 3'), undefined);
    next.drop('editor 1');
    next.keep('editor 4', () => ({ text: 'written as it quits' }));
    await next.flush();

    assert.deepStrictEqual(kept(), ['editor%202.json', 'editor%204.json']);
    const third = await recoveryCopies(copies, fakeTimer().timer);
    assert.deepStrictEqual(third.peek('editor 2'), { text: 'never shown' });
    assert.deepStrictEqual(third.take('editor 2'), { text: 'never shown' });
  });

  test('skips a copy it cannot read, as one cut short by a crash', async () => {
    fs.mkdirSync(copies);
    fs.writeFileSync(path.join(copies, 'editor%201.json'), '{"text": "cut');
    fs.writeFileSync(path.join(copies, 'notes.txt'), 'other');
    const recovery = await recoveryCopies(copies, fakeTimer().timer);
    assert.strictEqual(recovery.take('editor 1'), undefined);
  });

  test('goes on keeping copies after one could not be removed, as a copy held open by another program failed its removal and every copy after it went unwritten', async () => {
    const recovery = await recoveryCopies(copies);
    fs.mkdirSync(path.join(copies, 'editor%201.json', 'held'), {
      recursive: true,
    });
    recovery.drop('editor 1');
    recovery.keep('editor 2', () => ({ text: 'two' }));
    await recovery.flush();
    assert.ok(kept().includes('editor%202.json'), String(kept()));
  });

  test('debounces rapid keep calls and skips rewriting when serialized content is unchanged', async () => {
    const { timer, waiting, fire } = fakeTimer();
    const recovery = await recoveryCopies(copies, timer);
    recovery.keep('editor 1', () => ({ text: 'one' }));
    const [firstTimer] = waiting();
    recovery.keep('editor 1', () => ({ text: 'two' }));
    const [secondTimer] = waiting();
    assert.strictEqual(waiting().length, 1);
    assert.notStrictEqual(firstTimer, secondTimer);

    const renameSpy = vi.spyOn(fs.promises, 'rename');
    try {
      await fire();
      await recovery.flush();
      assert.strictEqual(renameSpy.mock.calls.length, 1);

      recovery.keep('editor 1', () => ({ text: 'two' }));
      await fire();
      await recovery.flush();
      assert.strictEqual(renameSpy.mock.calls.length, 1);

      recovery.drop('editor 1');
      recovery.keep('editor 1', () => ({ text: 'two' }));
      await fire();
      await recovery.flush();
      assert.strictEqual(renameSpy.mock.calls.length, 2);
    } finally {
      renameSpy.mockRestore();
    }
  });

  test('preserves a freshly kept copy after drop while an earlier flush is in flight and skips a second key dropped mid-batch', async () => {
    const { timer } = fakeTimer();
    const recovery = await recoveryCopies(copies, timer);
    const firstWriteGate = Promise.withResolvers<void>();
    const firstWriteEntered = Promise.withResolvers<void>();
    const realRename = fs.promises.rename.bind(fs.promises);
    let renames = 0;
    const renameSpy = vi
      .spyOn(fs.promises, 'rename')
      .mockImplementation((from, to) => {
        renames += 1;
        if (renames === 1) {
          firstWriteEntered.resolve();
          return firstWriteGate.promise.then(() => realRename(from, to));
        }
        return realRename(from, to);
      });
    try {
      recovery.keep('editor 1', () => ({ text: 'first' }));
      recovery.keep('editor 2', () => ({ text: 'dropped-mid-batch' }));
      const firstFlush = recovery.flush();
      await firstWriteEntered.promise;

      recovery.drop('editor 1');
      recovery.keep('editor 1', () => ({ text: 'fresh' }));
      recovery.drop('editor 2');

      firstWriteGate.resolve();
      await firstFlush;
      await recovery.flush();

      assert.deepStrictEqual(kept(), ['editor%201.json']);
      assert.deepStrictEqual(
        JSON.parse(
          fs.readFileSync(path.join(copies, 'editor%201.json'), 'utf8'),
        ),
        { text: 'fresh' },
      );

      recovery.keep('editor 2', () => ({ text: 'dropped-mid-batch' }));
      await recovery.flush();
      assert.deepStrictEqual(kept(), ['editor%201.json', 'editor%202.json']);
    } finally {
      renameSpy.mockRestore();
    }
  });

  test('caps debouncing at maxWait and resets the wait window when drop empties pending copies', async () => {
    let clock = 0;
    const { timer, waiting } = fakeTimer();
    const recovery = await recoveryCopies(
      copies,
      timer,
      1000,
      5000,
      () => clock,
    );

    recovery.keep('editor 1', () => ({ text: 'a' }));
    assert.strictEqual(waiting()[0]?.ms, 1000);
    clock = 4500;
    recovery.keep('editor 1', () => ({ text: 'b' }));
    const [cappedTimer] = waiting();
    assert.strictEqual(cappedTimer?.ms, 500);
    clock = 5500;
    recovery.keep('editor 1', () => ({ text: 'c' }));
    assert.strictEqual(waiting()[0], cappedTimer);

    recovery.drop('editor 1');
    assert.strictEqual(waiting().length, 0);
    clock = 10_000;
    recovery.keep('editor 1', () => ({ text: 'd' }));
    assert.strictEqual(waiting()[0]?.ms, 1000);
  });
});
