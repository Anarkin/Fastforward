import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { shellMenuThread } from '../../../../../tools/commander/main/shellMenuThread';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

vi.mock('koffi', () => ({
  default: { load: () => ({ func: () => () => 1 }) },
}));

const startsOf = (folder: string) =>
  fs.readFileSync(path.join(folder, 'starts'), 'utf8').length;

const workerIn = (folder: string, onAsk: string) => {
  fs.writeFileSync(path.join(folder, 'starts'), '');
  fs.writeFileSync(
    path.join(folder, 'shellMenuWorker.js'),
    `
const fs = require('node:fs');
const path = require('node:path');
const { parentPort, workerData } = require('node:worker_threads');
const folder = workerData.koffi;
const flags = new Int32Array(workerData.shared);
const started = fs.readFileSync(path.join(folder, 'starts'), 'utf8').length;
fs.appendFileSync(path.join(folder, 'starts'), 'x');
parentPort.postMessage({ ready: true });
parentPort.on('message', (ask) => {
  ${onAsk}
});
`,
  );
};

const show = (folder: string) => {
  const thread = shellMenuThread(folder, folder);
  assert.ok(thread !== undefined);
  return {
    thread,
    shown: thread.show(Buffer.alloc(8), ['a.txt'], { x: 1, y: 2 }, false),
  };
};

suite('Thread of the menu of Windows', () => {
  let folder = '';

  beforeEach(() => {
    folder = tempFolder('shell-menu-thread');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('shows a menu asked as its thread ends of itself on a thread started anew, as an ask that landed on a thread ending with no close asked was refused with exit 0', async () => {
    workerIn(
      folder,
      `if (started === 0) { process.exit(0); }
  parentPort.postMessage({ shown: ask.id });`,
    );
    await show(folder).shown;
    assert.strictEqual(startsOf(folder), 2);
  });

  test('refuses an ask its thread ended on once asked to close, starting no thread anew, as the app is quitting', async () => {
    workerIn(
      folder,
      `while (Atomics.load(flags, 0) === 0) { Atomics.wait(flags, 0, 0, 10); }
  process.exit(0);`,
    );
    const { thread, shown } = show(folder);
    const refused = assert.rejects(shown, /exit 0/);
    thread.close();
    await refused;
    assert.strictEqual(startsOf(folder), 1);
  });

  test('waits for a closing worker to exit before starting a replacement worker', async () => {
    workerIn(
      folder,
      `if (started === 0) {
        while (Atomics.load(flags, 0) === 0) { Atomics.wait(flags, 0, 0, 10); }
        Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80);
        fs.appendFileSync(path.join(folder, 'events'), 'exit0\\n');
        process.exit(0);
      }
      fs.appendFileSync(path.join(folder, 'events'), 'start1\\n');
      parentPort.postMessage({ shown: ask.id });`,
    );
    const thread = shellMenuThread(folder, folder);
    assert.ok(thread !== undefined);
    const first = thread.show(
      Buffer.alloc(8),
      ['a.txt'],
      { x: 1, y: 2 },
      false,
    );
    const refused = assert.rejects(first, /exit 0/);
    await new Promise((resolve) => setTimeout(resolve, 40));
    thread.close();
    const second = thread.show(
      Buffer.alloc(8),
      ['b.txt'],
      { x: 1, y: 2 },
      false,
    );
    await refused;
    await second;
    thread.close();
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'events'), 'utf8'),
      'exit0\nstart1\n',
    );
  });

  test('cancels a queued show if close is called again while waiting for a closing worker to exit', async () => {
    workerIn(
      folder,
      `while (Atomics.load(flags, 0) === 0) { Atomics.wait(flags, 0, 0, 10); }
      Atomics.wait(new Int32Array(new SharedArrayBuffer(4)), 0, 0, 80);
      process.exit(0);`,
    );
    const thread = shellMenuThread(folder, folder);
    assert.ok(thread !== undefined);
    const first = thread.show(
      Buffer.alloc(8),
      ['a.txt'],
      { x: 1, y: 2 },
      false,
    );
    const refusedFirst = assert.rejects(first, /exit 0/);
    await new Promise((resolve) => setTimeout(resolve, 40));
    thread.close();
    const second = thread.show(
      Buffer.alloc(8),
      ['b.txt'],
      { x: 1, y: 2 },
      false,
    );
    const refusedSecond = assert.rejects(second);
    thread.close();
    await refusedFirst;
    await refusedSecond;
    assert.strictEqual(startsOf(folder), 1);
  });
});
