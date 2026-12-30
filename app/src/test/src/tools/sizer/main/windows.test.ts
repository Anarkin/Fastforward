import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { windowsSizerPlatform } from '../../../../../tools/sizer/main/windows';
import {
  sizerWorkerCloseAt,
  sizerWorkerCloseCode,
  sizerWorkerThreadIdAt,
} from '../../../../../tools/sizer/main/windowsProtocol';
import type { ResizeEvent } from '../../../../../tools/sizer/main/tool';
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

function writeFakeSizerWorker(folder: string): void {
  fs.writeFileSync(
    path.join(folder, 'resizeWatchWorker.js'),
    `
const { parentPort, workerData } = require('node:worker_threads');
const flags = new Int32Array(workerData.shared);
const threads = new Uint32Array(workerData.shared);
Atomics.store(threads, ${sizerWorkerThreadIdAt}, 5151);
parentPort.postMessage({ type: 'ready' });
parentPort.on('message', (ask) => {
  if (ask.type === 'active') {
    parentPort.postMessage({
      type: 'active',
      id: ask.id,
      target: {
        id: '999',
        title: 'Editor',
        physical: { width: 1600, height: 900 },
        logical: { width: 1280, height: 720 },
        scaleFactor: 1.25,
        workAreaPhysical: { left: 0, top: 0, width: 1920, height: 1032 },
        workAreaLogical: { left: 0, top: 0, width: 1536, height: 826 },
      },
    });
  } else if (ask.type === 'focus') {
    parentPort.postMessage({
      type: 'focus',
      id: ask.id,
      focused: ask.handleId === '999',
    });
  } else if (ask.type === 'resize') {
    parentPort.postMessage({
      type: 'resize',
      id: ask.id,
      result: ask.handleId === 'elevated' ? 'elevated' : 'ok',
    });
  } else if (ask.type === 'watch' && ask.enabled) {
    parentPort.postMessage({
      type: 'resizing',
      physical: { width: 1600, height: 900 },
      logical: { width: 1280, height: 720 },
      scaleFactor: 1.25,
      boundsPhysical: { left: 125, top: 125, width: 1600, height: 900 },
      workAreaPhysical: { left: 0, top: 0, width: 1920, height: 1032 },
    });
    parentPort.postMessage({ type: 'resizeEnd' });
  }
});
const timer = setInterval(() => {
  if (Atomics.load(flags, ${sizerWorkerCloseAt}) !== 0) {
    clearInterval(timer);
    process.exit(0);
  }
}, 5);
`,
  );
}

suite('windowsSizerPlatform', () => {
  let folder = '';

  beforeEach(() => {
    folder = tempFolder('windows-sizer');
    posted.length = 0;
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('queries active window, resizes targets, relays live resize events in DIPs, and closes cleanly', async () => {
    writeFakeSizerWorker(folder);
    const before = process.listenerCount('exit');
    const platform = windowsSizerPlatform({
      folder,
      koffiFile: folder,
      physicalToDipBox: (box, scale) => ({
        left: Math.round(box.left / scale),
        top: Math.round(box.top / scale),
        width: Math.round(box.width / scale),
        height: Math.round(box.height / scale),
      }),
    });
    assert.ok(platform !== undefined);
    try {
      const target = await platform.activeWindow();
      assert.strictEqual(target?.id, '999');
      assert.strictEqual(target?.title, 'Editor');
      assert.deepStrictEqual(target?.physical, { width: 1600, height: 900 });
      assert.deepStrictEqual(target?.logical, { width: 1280, height: 720 });

      assert.strictEqual(await platform.focusWindow('999'), true);
      assert.strictEqual(await platform.focusWindow('0'), false);

      assert.strictEqual(
        await platform.resizeWindow(
          '999',
          {
            physical: { width: 1280, height: 720 },
            logical: { width: 1024, height: 576 },
            scaleFactor: 1.25,
          },
          'physical',
        ),
        'ok',
      );
      assert.strictEqual(
        await platform.resizeWindow(
          'elevated',
          {
            physical: { width: 1280, height: 720 },
            logical: { width: 1024, height: 576 },
            scaleFactor: 1.25,
          },
          'physical',
        ),
        'elevated',
      );

      const events: ResizeEvent[] = [];
      const done = Promise.withResolvers<void>();
      const stop = platform.startResizeWatch((event) => {
        events.push(event);
        if (event.kind === 'end') {
          done.resolve();
        }
      });
      await done.promise;
      stop();
      assert.deepStrictEqual(events, [
        {
          kind: 'resize',
          physical: { width: 1600, height: 900 },
          logical: { width: 1280, height: 720 },
          scaleFactor: 1.25,
          anchorBox: { left: 100, top: 100, width: 1280, height: 720 },
          workArea: { left: 0, top: 0, width: 1536, height: 826 },
        },
        { kind: 'end' },
      ]);
    } finally {
      platform.close();
    }
    assert.strictEqual(process.listenerCount('exit'), before);
    assert.ok(
      posted.some(
        ([threadId, code]) =>
          threadId === 5151 && code === sizerWorkerCloseCode,
      ),
    );
  });
});
