import * as assert from 'node:assert';
import { createRequire } from 'node:module';
import * as path from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { windowsSizerPlatform } from '../../../../../tools/sizer/main/windows';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let built = '';

beforeAll(async () => {
  built = tempFolder('sizer-win-worker');
  await build({
    entryPoints: {
      resizeWatchWorker: path.join(
        __dirname,
        '../../../../../tools/sizer/main/windowsWorker.ts',
      ),
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outdir: built,
    logLevel: 'silent',
  });
});

afterAll(() => {
  removeFolder(built);
});

suite('Bundled Windows Sizer worker', () => {
  test('loads real Win32 bindings via koffi, inspects the foreground window, installs resize hooks, and closes cleanly', async () => {
    if (process.platform !== 'win32') {
      return;
    }
    const koffiPath = createRequire(__filename).resolve('koffi');
    const platform = windowsSizerPlatform({
      folder: built,
      koffiFile: koffiPath,
      physicalToDipBox: (box, scale) => ({
        left: Math.round(box.left / scale),
        top: Math.round(box.top / scale),
        width: Math.max(1, Math.round(box.width / scale)),
        height: Math.max(1, Math.round(box.height / scale)),
      }),
    });
    assert.ok(platform !== undefined);
    try {
      const stopWatch = platform.startResizeWatch(() => undefined);
      const active = await platform.activeWindow();
      if (active !== undefined) {
        assert.ok(active.physical.width > 0);
        assert.ok(active.physical.height > 0);
        assert.ok(active.logical.width > 0);
        assert.ok(active.logical.height > 0);
        assert.ok(active.scaleFactor > 0);
        assert.ok(active.workAreaPhysical.width > 0);
        assert.ok(active.workAreaPhysical.height > 0);
        platform.setExcludedHandles([active.id]);
        const excluded = await platform.activeWindow();
        assert.strictEqual(excluded, undefined);
        platform.setExcludedHandles([]);
      }
      assert.strictEqual(await platform.focusWindow('0'), false);
      const missing = await platform.resizeWindow(
        '0',
        {
          physical: { width: 800, height: 600 },
          logical: { width: 800, height: 600 },
          scaleFactor: 1,
        },
        'physical',
      );
      assert.strictEqual(missing, 'gone');
      stopWatch();
    } finally {
      platform.close();
    }
  });
});
