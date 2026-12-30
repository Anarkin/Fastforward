import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  windowsComAnswerOf,
  windowsComAskOf,
} from '../../../../../tools/commander/main/windowsComAsks';
import { windowsComThread } from '../../../../../tools/commander/main/windowsComThread';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { waitFor } from '../../../../helpers/fixtures';

const startsOf = (folder: string) =>
  fs.readFileSync(path.join(folder, 'starts'), 'utf8').length;

const closesOf = (folder: string) =>
  fs.existsSync(path.join(folder, 'closes'))
    ? fs.readFileSync(path.join(folder, 'closes'), 'utf8').length
    : 0;

const workerIn = (folder: string, onAsk: string) => {
  fs.writeFileSync(path.join(folder, 'starts'), '');
  fs.writeFileSync(
    path.join(folder, 'windowsComWorker.js'),
    `
const fs = require('node:fs');
const path = require('node:path');
const { parentPort, workerData } = require('node:worker_threads');
const folder = workerData.koffi;
const started = fs.readFileSync(path.join(folder, 'starts'), 'utf8').length;
fs.appendFileSync(path.join(folder, 'starts'), 'x');
parentPort.on('message', (ask) => {
  if (ask.kind === 'close') {
    fs.appendFileSync(path.join(folder, 'closes'), 'c');
    parentPort.close();
    return;
  }
  ${onAsk}
});
`,
  );
};

suite('Windows STA COM worker thread', () => {
  let folder = '';

  beforeEach(() => {
    folder = tempFolder('windows-com-thread');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('returns undefined when the worker script is absent', () => {
    assert.strictEqual(windowsComThread(folder, folder), undefined);
  });

  test('serves knownFolder and streamsFromGoogleDrive concurrently on one lazy worker and closes gracefully on idle', async () => {
    workerIn(
      folder,
      `if (ask.kind === 'knownFolder') {
        parentPort.postMessage({
          id: ask.id,
          kind: 'knownFolder',
          folder: ask.name === 'shell:Windows' ? 'C:\\\\Windows' : undefined,
        });
      } else if (ask.kind === 'googleDriveStream') {
        parentPort.postMessage({
          id: ask.id,
          kind: 'googleDriveStream',
          streamed: ask.file.endsWith('.gdoc'),
        });
      } else if (ask.kind === 'queryRecycleBin') {
        parentPort.postMessage({
          id: ask.id,
          kind: 'queryRecycleBin',
          summary: {
            items: 3,
            bytes: 1024,
            volumes: [{ location: 'C:\\\\', items: 3, bytes: 1024 }],
          },
        });
      } else if (ask.kind === 'emptyRecycleBin') {
        parentPort.postMessage({
          id: ask.id,
          kind: 'emptyRecycleBin',
          result: { remaining: { items: 0, bytes: 0, volumes: [] } },
        });
      }`,
    );
    const thread = windowsComThread(folder, folder, {
      idleMillis: 60,
      closeWaitMillis: 500,
    });
    assert.ok(thread !== undefined);
    try {
      assert.strictEqual(startsOf(folder), 0);
      const [win, missing, streamed, local, binSummary, emptied] =
        await Promise.all([
          thread.knownFolder('shell:Windows'),
          thread.knownFolder('shell:Nope'),
          thread.streamsFromGoogleDrive('G:\\drive\\doc.gdoc'),
          thread.streamsFromGoogleDrive('C:\\local\\photo.jpg'),
          thread.queryRecycleBin(),
          thread.emptyRecycleBin(),
        ]);
      assert.strictEqual(win, 'C:\\Windows');
      assert.strictEqual(missing, undefined);
      assert.strictEqual(streamed, true);
      assert.strictEqual(local, false);
      assert.deepStrictEqual(binSummary, {
        items: 3,
        bytes: 1024,
        volumes: [{ location: 'C:\\', items: 3, bytes: 1024 }],
      });
      assert.deepStrictEqual(emptied, {
        remaining: { items: 0, bytes: 0, volumes: [] },
      });
      assert.strictEqual(startsOf(folder), 1);

      await waitFor(() => closesOf(folder) === 1, 'idle graceful close');
      assert.strictEqual(
        await thread.knownFolder('shell:Windows'),
        'C:\\Windows',
      );
      assert.strictEqual(startsOf(folder), 2);
    } finally {
      thread.close();
      await waitFor(() => closesOf(folder) === 2, 'explicit graceful close');
    }
  });

  test('retries at most once on unexpected clean exits and recovers after a worker crash without looping', async () => {
    workerIn(
      folder,
      `if (started === 0) {
        process.exit(0);
      }
      if (started === 1 && ask.name === 'shell:Crash') {
        process.exit(1);
      }
      if (ask.name === 'shell:DoubleCleanExit') {
        process.exit(0);
      }
      parentPort.postMessage({
        id: ask.id,
        kind: 'knownFolder',
        folder: 'C:\\\\Recovered',
      });`,
    );
    const thread = windowsComThread(folder, folder);
    assert.ok(thread !== undefined);
    try {
      assert.strictEqual(
        await thread.knownFolder('shell:Windows'),
        'C:\\Recovered',
      );
      assert.strictEqual(startsOf(folder), 2);

      assert.strictEqual(await thread.knownFolder('shell:Crash'), undefined);
      assert.strictEqual(startsOf(folder), 2);

      assert.strictEqual(
        await thread.knownFolder('shell:AfterCrash'),
        'C:\\Recovered',
      );
      assert.strictEqual(startsOf(folder), 3);

      assert.strictEqual(
        await thread.knownFolder('shell:DoubleCleanExit'),
        undefined,
      );
      assert.strictEqual(startsOf(folder), 4);

      assert.strictEqual(
        await thread.knownFolder('shell:AliveAgain'),
        'C:\\Recovered',
      );
      assert.strictEqual(startsOf(folder), 5);
    } finally {
      thread.close();
      await waitFor(() => closesOf(folder) === 1, 'graceful close on cleanup');
    }
  });

  test('settles pending requests with safe fallbacks on close, terminates hung workers, and refuses further starts', async () => {
    workerIn(
      folder,
      `if (ask.kind === 'knownFolder') {
        fs.writeFileSync(path.join(folder, 'blocked'), '1');
        const sab = new Int32Array(new SharedArrayBuffer(4));
        Atomics.wait(sab, 0, 0, 5000);
        fs.writeFileSync(path.join(folder, 'survived'), '1');
      }`,
    );
    const terminateSpy = vi.spyOn(Worker.prototype, 'terminate');
    try {
      const thread = windowsComThread(folder, folder, { closeWaitMillis: 40 });
      assert.ok(thread !== undefined);
      const pendingFolder = thread.knownFolder('shell:Windows');
      const pendingStream = thread.streamsFromGoogleDrive('C:\\file.txt');
      await waitFor(
        () => fs.existsSync(path.join(folder, 'blocked')),
        'worker entered blocking call',
      );
      const closedAt = Date.now();
      thread.close();
      assert.strictEqual(await pendingFolder, undefined);
      assert.strictEqual(await pendingStream, false);
      assert.strictEqual(await thread.knownFolder('shell:Windows'), undefined);
      assert.strictEqual(
        await thread.streamsFromGoogleDrive('C:\\file.txt'),
        false,
      );
      await assert.rejects(
        () => thread.queryRecycleBin(),
        /Recycle Bin worker stopped\./,
      );
      await assert.rejects(
        () => thread.emptyRecycleBin(),
        /Recycle Bin worker stopped\./,
      );
      assert.strictEqual(startsOf(folder), 1);
      await waitFor(
        () => terminateSpy.mock.calls.length === 1,
        'hung worker terminate called',
        2000,
      );
      const exitCode = await terminateSpy.mock.results[0]?.value;
      assert.strictEqual(typeof exitCode, 'number');
      assert.ok(Date.now() - closedAt < 2000);
      assert.strictEqual(closesOf(folder), 0);
      assert.strictEqual(fs.existsSync(path.join(folder, 'survived')), false);
    } finally {
      terminateSpy.mockRestore();
    }
  });

  test('returns safe fallbacks when worker replies with failed status', async () => {
    workerIn(
      folder,
      `parentPort.postMessage({ id: ask.id, kind: 'failed', message: 'COM error' });`,
    );
    const thread = windowsComThread(folder, folder);
    assert.ok(thread !== undefined);
    try {
      assert.strictEqual(await thread.knownFolder('shell:Windows'), undefined);
      assert.strictEqual(
        await thread.streamsFromGoogleDrive('C:\\file.txt'),
        false,
      );
      await assert.rejects(() => thread.queryRecycleBin(), /COM error/);
      await assert.rejects(() => thread.emptyRecycleBin(), /COM error/);
      assert.strictEqual(startsOf(folder), 1);
    } finally {
      thread.close();
      await waitFor(() => closesOf(folder) === 1, 'graceful close after fail');
    }
  });

  test('validates worker ask and answer message shapes strictly', () => {
    assert.deepStrictEqual(windowsComAskOf({ kind: 'close' }), {
      kind: 'close',
    });
    assert.deepStrictEqual(
      windowsComAskOf({ id: 1, kind: 'knownFolder', name: 'shell:Windows' }),
      { id: 1, kind: 'knownFolder', name: 'shell:Windows' },
    );
    assert.deepStrictEqual(
      windowsComAskOf({ id: 2, kind: 'googleDriveStream', file: 'C:\\a.txt' }),
      { id: 2, kind: 'googleDriveStream', file: 'C:\\a.txt' },
    );
    assert.deepStrictEqual(
      windowsComAskOf({ id: 3, kind: 'queryRecycleBin' }),
      { id: 3, kind: 'queryRecycleBin' },
    );
    assert.deepStrictEqual(
      windowsComAskOf({ id: 4, kind: 'emptyRecycleBin' }),
      { id: 4, kind: 'emptyRecycleBin' },
    );
    assert.strictEqual(windowsComAskOf(null), undefined);
    assert.strictEqual(
      windowsComAskOf({ id: 0, kind: 'knownFolder', name: 'shell:Windows' }),
      undefined,
    );
    assert.strictEqual(
      windowsComAskOf({ id: 1, kind: 'knownFolder', name: 123 }),
      undefined,
    );
    assert.strictEqual(windowsComAskOf({ id: 1, kind: 'unknown' }), undefined);

    assert.deepStrictEqual(
      windowsComAnswerOf({ id: 1, kind: 'knownFolder', folder: undefined }),
      { id: 1, kind: 'knownFolder', folder: undefined },
    );
    assert.deepStrictEqual(
      windowsComAnswerOf({ id: 2, kind: 'googleDriveStream', streamed: true }),
      { id: 2, kind: 'googleDriveStream', streamed: true },
    );
    assert.deepStrictEqual(
      windowsComAnswerOf({ id: 3, kind: 'failed', message: 'boom' }),
      { id: 3, kind: 'failed', message: 'boom' },
    );
    assert.deepStrictEqual(
      windowsComAnswerOf({
        id: 4,
        kind: 'queryRecycleBin',
        summary: {
          items: 2,
          bytes: 512,
          volumes: [{ location: 'C:\\', items: 2, bytes: 512 }],
        },
      }),
      {
        id: 4,
        kind: 'queryRecycleBin',
        summary: {
          items: 2,
          bytes: 512,
          volumes: [{ location: 'C:\\', items: 2, bytes: 512 }],
        },
      },
    );
    assert.deepStrictEqual(
      windowsComAnswerOf({
        id: 5,
        kind: 'emptyRecycleBin',
        result: {
          remaining: { items: 0, bytes: 0, volumes: [] },
          failedReason: 'Locked',
        },
      }),
      {
        id: 5,
        kind: 'emptyRecycleBin',
        result: {
          remaining: { items: 0, bytes: 0, volumes: [] },
          failedReason: 'Locked',
        },
      },
    );
    assert.strictEqual(
      windowsComAnswerOf({
        id: 4,
        kind: 'queryRecycleBin',
        summary: { items: -1, bytes: 0, volumes: [] },
      }),
      undefined,
    );
    assert.deepStrictEqual(
      windowsComAnswerOf({
        id: 6,
        kind: 'emptyRecycleBin',
        result: { remaining: undefined, failedReason: 'Failed' },
      }),
      {
        id: 6,
        kind: 'emptyRecycleBin',
        result: { remaining: undefined, failedReason: 'Failed' },
      },
    );
    assert.strictEqual(
      windowsComAnswerOf({
        id: 6,
        kind: 'emptyRecycleBin',
        result: { remaining: 'bad' },
      }),
      undefined,
    );
    assert.strictEqual(
      windowsComAnswerOf({ id: -1, kind: 'knownFolder', folder: 'x' }),
      undefined,
    );
    assert.strictEqual(
      windowsComAnswerOf({ id: 1, kind: 'knownFolder', folder: 42 }),
      undefined,
    );
    assert.strictEqual(
      windowsComAnswerOf({ id: 1, kind: 'googleDriveStream', streamed: 'yes' }),
      undefined,
    );
  });
});
