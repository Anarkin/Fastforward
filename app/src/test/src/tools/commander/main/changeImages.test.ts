import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { encodeBmp } from '../../../../../lib/page/bmp';
import { maxImageSize } from '../../../../../lib/shared/images';
import { ChangeImageBroker } from '../../../../../tools/commander/main/changeImageBroker';
import {
  runChangeImages,
  verifyEncodedImage,
} from '../../../../../tools/commander/main/changeImages';
import { inspectChangeFile } from '../../../../../tools/commander/main/changeInspection';
import type { ChangeFileInfo } from '../../../../../tools/commander/shared/changeFiles';
import { changeImageUrl } from '../../../../../tools/commander/shared/imagePlan';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import {
  makeConfig,
  makeFakePage,
  syntheticJpeg,
  syntheticPng,
  syntheticWebp,
  tempArtifacts,
} from './changeImageFixtures';

suite('Main-process image resizing safety', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('change-images');
  });

  afterEach(() => {
    for (const entry of fs.readdirSync(folder)) {
      const full = path.join(folder, entry);
      try {
        fs.chmodSync(full, 0o666);
      } catch {}
    }
    removeFolder(folder);
  });

  test('verifyEncodedImage accepts valid matching formats and rejects empty, oversized, truncated, wrong magic, or mismatched dimensions', () => {
    const valid = syntheticJpeg(400, 300);
    assert.strictEqual(
      verifyEncodedImage(valid, 'image/jpeg', { width: 400, height: 300 }),
      valid,
    );
    const validPng = syntheticPng(400, 300);
    assert.strictEqual(
      verifyEncodedImage(validPng, 'image/png', { width: 400, height: 300 }),
      validPng,
    );
    const validWebp = syntheticWebp(400, 300);
    assert.strictEqual(
      verifyEncodedImage(validWebp, 'image/webp', { width: 400, height: 300 }),
      validWebp,
    );
    const validBmp = encodeBmp(2, 2, new Uint8ClampedArray(16));
    assert.strictEqual(
      verifyEncodedImage(validBmp, 'image/bmp', { width: 2, height: 2 }),
      validBmp,
    );
    assert.throws(() =>
      verifyEncodedImage(undefined, 'image/jpeg', { width: 400, height: 300 }),
    );
    assert.throws(() =>
      verifyEncodedImage(new Uint8Array(0), 'image/jpeg', {
        width: 400,
        height: 300,
      }),
    );
    assert.throws(() =>
      verifyEncodedImage(syntheticPng(400, 300), 'image/jpeg', {
        width: 400,
        height: 300,
      }),
    );
    assert.throws(() =>
      verifyEncodedImage(syntheticJpeg(399, 300), 'image/jpeg', {
        width: 400,
        height: 300,
      }),
    );
    assert.throws(() =>
      verifyEncodedImage(
        valid.subarray(0, valid.byteLength - 2),
        'image/jpeg',
        {
          width: 400,
          height: 300,
        },
      ),
    );
    assert.throws(() =>
      verifyEncodedImage(
        validPng.subarray(0, validPng.byteLength - 12),
        'image/png',
        { width: 400, height: 300 },
      ),
    );
    assert.throws(() =>
      verifyEncodedImage(
        validWebp.subarray(0, validWebp.byteLength - 1),
        'image/webp',
        { width: 400, height: 300 },
      ),
    );
    assert.throws(() =>
      verifyEncodedImage(
        validBmp.subarray(0, validBmp.byteLength - 4),
        'image/bmp',
        { width: 2, height: 2 },
      ),
    );
    const oversized = new Uint8Array(0);
    Object.defineProperty(oversized, 'byteLength', {
      value: maxImageSize + 1,
    });
    assert.throws(() =>
      verifyEncodedImage(oversized, 'image/jpeg', { width: 400, height: 300 }),
    );
  });

  test('overwrites safely, commits ExifTool-modified bytes, preserves timestamps, skips copyMetadata for BMP, and leaves no temp files', async () => {
    const file = path.join(folder, 'photo.jpg');
    const bmpFile = path.join(folder, 'icon.bmp');
    const original = syntheticJpeg(4000, 3000, 512);
    const resized = syntheticJpeg(2000, 1500, 128);
    const withMeta = syntheticJpeg(2000, 1500, 224);
    const origBmp = encodeBmp(4, 2, new Uint8ClampedArray(32));
    const outBmp = encodeBmp(2, 1, new Uint8ClampedArray(8));
    fs.writeFileSync(file, original);
    fs.writeFileSync(bmpFile, origBmp);
    const oldTime = new Date('2024-05-10T12:34:56.000Z');
    fs.utimesSync(file, oldTime, oldTime);

    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
      queueMicrotask(() => {
        const bytes = req.mimeType === 'image/bmp' ? outBmp : resized;
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: true,
          bytes,
          width: req.targetWidth,
          height: req.targetHeight,
        });
      });
    });

    const copiedCalls: {
      source: string;
      target: string;
      width: number;
      height: number;
    }[] = [];
    const inspected = await inspectChangeFile(
      folder,
      'photo.jpg',
      process.platform,
    );
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [inspected],
      existingRelatives: ['photo.jpg', 'icon.bmp'],
      config: makeConfig({
        width: 2000,
        height: 2000,
        quality: 66,
        keepMetadata: true,
        keepDates: true,
      }),
      platform: process.platform,
      broker,
      mediaMetadata: {
        read: async () => new Map(),
        writeDate: async () => undefined,
        copyMetadata: async (source, target, size) => {
          copiedCalls.push({
            source,
            target,
            width: size.width,
            height: size.height,
          });
          assert.notStrictEqual(path.resolve(source), path.resolve(target));
          fs.writeFileSync(target, withMeta);
        },
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 1);
    assert.strictEqual(outcome.failed, 0);
    assert.strictEqual(outcome.beforeBytes, original.byteLength);
    assert.strictEqual(outcome.afterBytes, withMeta.byteLength);
    assert.deepStrictEqual(copiedCalls.length, 1);
    assert.strictEqual(copiedCalls[0]?.width, 2000);
    assert.strictEqual(copiedCalls[0]?.height, 1500);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(file)), withMeta);
    assert.ok(Math.abs(fs.statSync(file).mtimeMs - oldTime.getTime()) < 2000);

    const inspectedBmp = await inspectChangeFile(
      folder,
      'icon.bmp',
      process.platform,
    );
    const bmpOutcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [inspectedBmp],
      existingRelatives: ['photo.jpg', 'icon.bmp'],
      config: makeConfig({ mode: 'percent', percent: 50, keepMetadata: true }),
      platform: process.platform,
      broker,
      mediaMetadata: {
        read: async () => new Map(),
        writeDate: async () => undefined,
        copyMetadata: async () => {
          throw new Error('BMP must not invoke copyMetadata');
        },
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });
    assert.strictEqual(bmpOutcome.succeeded, 1);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(bmpFile)), outBmp);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('never modifies the original file when worker output is corrupt, wrong format, wrong size, or errors', async () => {
    const cases: {
      name: string;
      reply: Partial<{ ok: boolean; bytes: Uint8Array; error: string }>;
    }[] = [
      { name: 'empty.jpg', reply: { ok: true, bytes: new Uint8Array(0) } },
      {
        name: 'wrong-magic.jpg',
        reply: { ok: true, bytes: syntheticPng(2000, 1500) },
      },
      {
        name: 'wrong-dims.jpg',
        reply: { ok: true, bytes: syntheticJpeg(100, 100) },
      },
      { name: 'worker-fail.jpg', reply: { ok: false, error: 'decode error' } },
    ];
    const originals = new Map<string, Uint8Array>();
    const items: ChangeFileInfo[] = [];
    for (const c of cases) {
      const data = syntheticJpeg(4000, 3000, 200);
      originals.set(c.name, data);
      fs.writeFileSync(path.join(folder, c.name), data);
      items.push(await inspectChangeFile(folder, c.name, process.platform));
    }

    let reqIndex = 0;
    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
      const chosen = cases[reqIndex++];
      queueMicrotask(() => {
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: chosen?.reply.ok ?? false,
          ...(chosen?.reply.bytes !== undefined && {
            bytes: chosen.reply.bytes,
          }),
          ...(chosen?.reply.error !== undefined && {
            error: chosen.reply.error,
          }),
        });
      });
    });

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items,
      existingRelatives: cases.map((c) => c.name),
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, cases.length);
    for (const [name, expected] of originals) {
      assert.deepStrictEqual(
        new Uint8Array(fs.readFileSync(path.join(folder, name))),
        expected,
        name,
      );
    }
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('protects original photo when ExifTool fails or corrupts temp file, while continuing remaining batch items', async () => {
    const badMeta = path.join(folder, 'a-bad-meta.jpg');
    const corruptMeta = path.join(folder, 'b-corrupt-meta.jpg');
    const good = path.join(folder, 'c-good.jpg');
    const origA = syntheticJpeg(4000, 3000, 100);
    const origB = syntheticJpeg(4000, 3000, 110);
    const origC = syntheticJpeg(4000, 3000, 120);
    const resized = syntheticJpeg(2000, 1500, 40);
    fs.writeFileSync(badMeta, origA);
    fs.writeFileSync(corruptMeta, origB);
    fs.writeFileSync(good, origC);

    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
      queueMicrotask(() => {
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: true,
          bytes: resized,
        });
      });
    });

    const items = await Promise.all(
      ['a-bad-meta.jpg', 'b-corrupt-meta.jpg', 'c-good.jpg'].map((name) =>
        inspectChangeFile(folder, name, process.platform),
      ),
    );
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items,
      existingRelatives: ['a-bad-meta.jpg', 'b-corrupt-meta.jpg', 'c-good.jpg'],
      config: makeConfig({ width: 2000, height: 2000, keepMetadata: true }),
      platform: process.platform,
      broker,
      mediaMetadata: {
        read: async () => new Map(),
        writeDate: async () => undefined,
        copyMetadata: async (source, target) => {
          if (source.endsWith('a-bad-meta.jpg')) {
            throw new Error('ExifTool failed');
          }
          if (source.endsWith('b-corrupt-meta.jpg')) {
            fs.writeFileSync(target, Buffer.from('corrupted'));
          }
        },
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 1);
    assert.strictEqual(outcome.failed, 2);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(badMeta)), origA);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(corruptMeta)), origB);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(good)), resized);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('detects concurrent disk edits before overwriting and preserves the newer file untouched', async () => {
    const file = path.join(folder, 'race.jpg');
    const original = syntheticJpeg(4000, 3000, 100);
    const concurrentEdit = syntheticJpeg(4000, 3000, 333);
    const resized = syntheticJpeg(2000, 1500, 40);
    fs.writeFileSync(file, original);

    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
      fs.writeFileSync(file, concurrentEdit);
      queueMicrotask(() => {
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: true,
          bytes: resized,
        });
      });
    });

    const inspected = await inspectChangeFile(
      folder,
      'race.jpg',
      process.platform,
    );
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [inspected],
      existingRelatives: ['race.jpg'],
      config: makeConfig({ width: 2000, height: 2000, keepMetadata: false }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, 1);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(file)),
      concurrentEdit,
    );
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('refuses read-only files without modifying them', async () => {
    const file = path.join(folder, 'locked.jpg');
    const original = syntheticJpeg(4000, 3000, 100);
    fs.writeFileSync(file, original);
    fs.chmodSync(file, 0o444);

    const broker = new ChangeImageBroker();
    let renderRequested = false;
    const { page } = makeFakePage(() => {
      renderRequested = true;
    });

    const inspected = await inspectChangeFile(
      folder,
      'locked.jpg',
      process.platform,
    );
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [inspected],
      existingRelatives: ['locked.jpg'],
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    if (process.getuid?.() !== 0) {
      assert.strictEqual(outcome.succeeded, 0);
      assert.strictEqual(outcome.failed, 1);
      assert.strictEqual(renderRequested, false);
      assert.deepStrictEqual(new Uint8Array(fs.readFileSync(file)), original);
    }
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('format-changing overwrite creates new target before removing source and never clobbers an existing file', async () => {
    const pngFile = path.join(folder, 'shot.png');
    const pngBytes = syntheticPng(2000, 1500, 200);
    const jpgBytes = syntheticJpeg(2000, 1500, 80);
    fs.writeFileSync(pngFile, pngBytes);

    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
      queueMicrotask(() => {
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: true,
          bytes: jpgBytes,
        });
      });
    });

    const inspected = await inspectChangeFile(
      folder,
      'shot.png',
      process.platform,
    );
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [inspected],
      existingRelatives: ['shot.png'],
      config: makeConfig({
        mode: 'keepSize',
        format: 'jpeg',
        outputMode: 'overwrite',
        keepMetadata: false,
      }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 1);
    assert.strictEqual(fs.existsSync(pngFile), false);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(path.join(folder, 'shot.jpg'))),
      jpgBytes,
    );
    assert.deepStrictEqual(outcome.moved, [
      { from: 'shot.png', to: 'shot.jpg' },
    ]);
    assert.deepStrictEqual(tempArtifacts(folder), []);

    const clashPng = path.join(folder, 'clash.png');
    const clashJpg = path.join(folder, 'clash.jpg');
    const existingJpg = syntheticJpeg(500, 500, 99);
    fs.writeFileSync(clashPng, pngBytes);
    const clashItem = await inspectChangeFile(
      folder,
      'clash.png',
      process.platform,
    );
    const broker2 = new ChangeImageBroker();
    const { page: page2 } = makeFakePage((req, p) => {
      fs.writeFileSync(clashJpg, existingJpg);
      queueMicrotask(() => {
        broker2.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: true,
          bytes: jpgBytes,
        });
      });
    });
    const clashOutcome = await runChangeImages({
      folder,
      tab: 't1',
      page: page2,
      items: [clashItem],
      existingRelatives: ['clash.png'],
      config: makeConfig({
        mode: 'keepSize',
        format: 'jpeg',
        outputMode: 'overwrite',
        keepMetadata: false,
      }),
      platform: process.platform,
      broker: broker2,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });
    assert.strictEqual(clashOutcome.succeeded, 0);
    assert.strictEqual(clashOutcome.failed, 1);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(clashPng)), pngBytes);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(clashJpg)),
      existingJpg,
    );
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('Save copy writes sibling copies while leaving originals untouched and refusing mid-flight collisions', async () => {
    const orig = path.join(folder, 'pic.jpg');
    const origBytes = syntheticJpeg(4000, 3000, 200);
    const resized = syntheticJpeg(2000, 1500, 60);
    fs.writeFileSync(orig, origBytes);

    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
      queueMicrotask(() => {
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: true,
          bytes: resized,
        });
      });
    });

    const item = await inspectChangeFile(folder, 'pic.jpg', process.platform);
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['pic.jpg'],
      config: makeConfig({
        width: 2000,
        height: 2000,
        outputMode: 'copy',
        suffix: '-small',
        keepMetadata: false,
      }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 1);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(orig)), origBytes);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(path.join(folder, 'pic-small.jpg'))),
      resized,
    );

    const raceOrig = path.join(folder, 'race-copy.jpg');
    const raceTarget = path.join(folder, 'race-copy-small.jpg');
    const newcomer = syntheticJpeg(100, 100, 32);
    fs.writeFileSync(raceOrig, origBytes);
    const raceItem = await inspectChangeFile(
      folder,
      'race-copy.jpg',
      process.platform,
    );
    const broker2 = new ChangeImageBroker();
    const { page: page2 } = makeFakePage((req, p) => {
      fs.writeFileSync(raceTarget, newcomer);
      queueMicrotask(() => {
        broker2.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: true,
          bytes: resized,
        });
      });
    });
    const raceOutcome = await runChangeImages({
      folder,
      tab: 't1',
      page: page2,
      items: [raceItem],
      existingRelatives: ['race-copy.jpg'],
      config: makeConfig({
        width: 2000,
        height: 2000,
        outputMode: 'copy',
        suffix: '-small',
        keepMetadata: false,
      }),
      platform: process.platform,
      broker: broker2,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });
    assert.strictEqual(raceOutcome.succeeded, 0);
    assert.strictEqual(raceOutcome.failed, 1);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(raceOrig)),
      origBytes,
    );
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(raceTarget)),
      newcomer,
    );
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('stops cleanly on abort without modifying unprocessed files and enforces scoped URL tokens', async () => {
    const names = ['1.jpg', '2.jpg', '3.jpg', '4.jpg'];
    const origBytes = syntheticJpeg(4000, 3000, 150);
    for (const name of names) {
      fs.writeFileSync(path.join(folder, name), origBytes);
    }

    const controller = new AbortController();
    const broker = new ChangeImageBroker();
    const seenUrls: string[] = [];
    const { page } = makeFakePage((req) => {
      seenUrls.push(req.url);
      controller.abort();
    });

    const items = await Promise.all(
      names.map((name) => inspectChangeFile(folder, name, process.platform)),
    );
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items,
      existingRelatives: names,
      config: makeConfig({ width: 2000, height: 2000, keepMetadata: false }),
      platform: process.platform,
      broker,
      signal: controller.signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.stopped, true);
    assert.strictEqual(outcome.succeeded, 0);
    for (const name of names) {
      assert.deepStrictEqual(
        new Uint8Array(fs.readFileSync(path.join(folder, name))),
        origBytes,
      );
    }
    assert.ok(seenUrls.length >= 1);
    const expired = await broker.serve(new URL(`app://host${seenUrls[0]}`));
    assert.strictEqual(expired.status, 404);
    const bogus = await broker.serve(
      new URL(`app://host${changeImageUrl('other', 'nope')}`),
    );
    assert.strictEqual(bogus.status, 404);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });
});
