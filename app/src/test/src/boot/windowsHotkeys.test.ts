import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  hotkeyCloseAskedAt,
  hotkeyCloseCode,
  hotkeyThreadIdAt,
} from '../../../boot/hotkeyProtocol';
import { windowsHotkeyHub } from '../../../boot/windowsHotkeys';
import { removeFolder, tempFolder } from '../../helpers/tempFolders';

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
  if (ask.type === 'bind' && ask.hotkey.vk === 0x4b) {
    parentPort.postMessage({ type: 'pressed', slot: ask.slot });
  }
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

suite('Windows global hotkey hub', () => {
  let folder = '';

  beforeEach(() => {
    folder = tempFolder('windows-hotkey');
    posted.length = 0;
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('shares one worker across multiple slots, routes presses by slot, and exits when the last slot closes', async () => {
    writeFakeWorker(folder);
    const before = process.listenerCount('exit');
    const hub = windowsHotkeyHub(folder, folder);
    assert.ok(hub !== undefined);

    try {
      const first = hub.slot();
      const second = hub.slot();
      let firstFired = 0;
      let secondFired = 0;
      const pressedSecond = Promise.withResolvers<void>();

      assert.strictEqual(
        await first.bind('Ctrl+J', () => {
          firstFired += 1;
        }),
        true,
      );
      assert.strictEqual(
        await second.bind('Ctrl+K', () => {
          secondFired += 1;
          pressedSecond.resolve();
        }),
        true,
      );
      await pressedSecond.promise;
      assert.strictEqual(process.listenerCount('exit'), before + 1);
      assert.strictEqual(firstFired, 0);
      assert.strictEqual(secondFired, 1);

      first.close();
      assert.strictEqual(process.listenerCount('exit'), before + 1);

      second.close();
      assert.strictEqual(process.listenerCount('exit'), before);
      assert.ok(
        posted.some(
          ([threadId, code]) => threadId === 4242 && code === hotkeyCloseCode,
        ),
      );
    } finally {
      hub.close();
    }
  });

  test('signals the worker thread to exit on process exit and removes its exit listener', async () => {
    writeFakeWorker(folder);
    const before = process.listenerCount('exit');
    const hub = windowsHotkeyHub(folder, folder);
    assert.ok(hub !== undefined);
    const slot = hub.slot();

    assert.strictEqual(await slot.bind('Ctrl+J', () => {}), true);
    assert.strictEqual(process.listenerCount('exit'), before + 1);

    const added = process.listeners('exit').at(-1);
    assert.strictEqual(typeof added, 'function');
    if (typeof added === 'function') {
      added(0);
    }

    assert.ok(
      posted.some(
        ([threadId, code]) => threadId === 4242 && code === hotkeyCloseCode,
      ),
    );
    assert.strictEqual(process.listenerCount('exit'), before);
    hub.close();
  });

  test('does not register a leaked hotkey when unbind or close races with bind awaiting worker shutdown, and closes issued slots on hub close', async () => {
    const asksLog = path.join(folder, 'asks.log');
    fs.writeFileSync(
      path.join(folder, 'hotkeyWorker.js'),
      `
const fs = require('node:fs');
const { parentPort, workerData } = require('node:worker_threads');
const flags = new Int32Array(workerData.shared);
const threads = new Uint32Array(workerData.shared);
Atomics.store(threads, ${hotkeyThreadIdAt}, 4242);
parentPort.postMessage({ type: 'ready' });
parentPort.on('message', (ask) => {
  fs.appendFileSync(${JSON.stringify(asksLog)}, JSON.stringify(ask) + '\\n');
  parentPort.postMessage({ type: 'bound', id: ask.id, ok: true });
});
const timer = setInterval(() => {
  if (Atomics.load(flags, ${hotkeyCloseAskedAt}) !== 0) {
    clearInterval(timer);
    setTimeout(() => process.exit(0), 60);
  }
}, 5);
`,
    );
    const hub = windowsHotkeyHub(folder, folder);
    assert.ok(hub !== undefined);
    try {
      const first = hub.slot();
      assert.strictEqual(await first.bind('Ctrl+J', () => {}), true);
      first.close();

      const second = hub.slot();
      const pendingBind = second.bind('Ctrl+K', () => {});
      await second.unbind();
      assert.strictEqual(await pendingBind, false);

      const lines: unknown[] = fs
        .readFileSync(asksLog, 'utf8')
        .trim()
        .split('\n')
        .filter(Boolean)
        .map((line): unknown => JSON.parse(line));
      assert.deepStrictEqual(
        lines.filter(
          (entry) =>
            typeof entry === 'object' &&
            entry !== null &&
            'slot' in entry &&
            entry.slot === 2,
        ),
        [],
      );

      hub.close();
      assert.strictEqual(await second.bind('Ctrl+L', () => {}), false);
    } finally {
      hub.close();
    }
  });
});
