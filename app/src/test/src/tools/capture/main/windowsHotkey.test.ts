import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  hotkeyCloseAskedAt,
  hotkeyCloseCode,
  hotkeyThreadIdAt,
} from '../../../../../tools/capture/main/hotkeyProtocol';
import { windowsHotkey } from '../../../../../tools/capture/main/windowsHotkey';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const posted: (readonly [number, number])[] = [];

vi.mock('koffi', () => ({
  default: {
    load: () => ({
      func: () => (threadId: number, code: number) => {
        posted.push([threadId, code]);
        return 1;
      },
    }),
  },
}));

function writeFakeWorker(folder: string): void {
  fs.writeFileSync(
    path.join(folder, 'hotkeyWorker.js'),
    `
const { parentPort, workerData } = require('node:worker_threads');
const flags = new Int32Array(workerData.shared);
const threads = new Uint32Array(workerData.shared);
Atomics.store(threads, ${hotkeyThreadIdAt}, 4242);
parentPort.postMessage({ type: 'ready' });
parentPort.on('message', (ask) => {
  parentPort.postMessage({ type: 'bound', id: ask.id, ok: true });
});
const timer = setInterval(() => {
  if (Atomics.load(flags, ${hotkeyCloseAskedAt}) !== 0) {
    clearInterval(timer);
    process.exit(0);
  }
}, 5);
`,
  );
}

suite('Windows global capture hotkey worker', () => {
  let folder = '';

  beforeEach(() => {
    folder = tempFolder('windows-hotkey');
    posted.length = 0;
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('signals the worker thread to exit on process exit so app.exit never hangs, and removes its exit listener once closed', async () => {
    writeFakeWorker(folder);
    const before = process.listenerCount('exit');
    const hotkey = windowsHotkey(folder, folder);
    assert.ok(hotkey !== undefined);

    assert.strictEqual(await hotkey.bind('Ctrl+K', () => {}), true);
    assert.strictEqual(process.listenerCount('exit'), before + 1);

    const exitListeners = process.listeners('exit');
    const added = exitListeners.at(-1);
    assert.strictEqual(typeof added, 'function');
    if (typeof added === 'function') {
      added(0);
    }

    assert.ok(
      posted.some(
        ([threadId, code]) => threadId === 4242 && code === hotkeyCloseCode,
      ),
      `expected close code posted to worker thread, saw ${JSON.stringify(posted)}`,
    );
    assert.strictEqual(process.listenerCount('exit'), before);
    hotkey.close();
  });

  test('removes its process exit listener when close() is called before process exit', async () => {
    writeFakeWorker(folder);
    const before = process.listenerCount('exit');
    const hotkey = windowsHotkey(folder, folder);
    assert.ok(hotkey !== undefined);

    assert.strictEqual(await hotkey.bind('Ctrl+K', () => {}), true);
    assert.strictEqual(process.listenerCount('exit'), before + 1);
    hotkey.close();
    assert.strictEqual(process.listenerCount('exit'), before);
  });
});
