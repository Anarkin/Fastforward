import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { shellMenuThread } from '../../../../../tools/commander/main/shellMenuThread';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

vi.mock('koffi', () => ({
  default: { load: () => ({ func: () => () => true }) },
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
});
