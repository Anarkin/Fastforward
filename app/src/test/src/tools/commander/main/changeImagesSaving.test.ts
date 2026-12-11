import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  heldRetries,
  saveFile as realSaveFile,
} from '../../../../../lib/main/fileSaving';
import type { Page } from '../../../../../shell/main/toolContract';
import { ChangeImageBroker } from '../../../../../tools/commander/main/changeImageBroker';
import {
  changeImagesNotice,
  runChangeImages,
} from '../../../../../tools/commander/main/changeImages';
import { inspectChangeFile } from '../../../../../tools/commander/main/changeInspection';
import type { ChangeFileInfo } from '../../../../../tools/commander/shared/changeFiles';
import type { CommanderToWebview } from '../../../../../tools/commander/shared/protocol';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import {
  makeConfig,
  makeFakePage as makeTrackedPage,
  syntheticJpeg,
  syntheticPng,
  tempArtifacts,
} from './changeImageFixtures';

const makeFakePage = (
  onRender: (
    message: Extract<CommanderToWebview, { type: 'changeImageRenderRequest' }>,
    page: Page,
  ) => void,
): Page => makeTrackedPage(onRender).page;

suite('Image saving safety and fault injection', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('change-images-saving');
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

  test('falls back cleanly to in-place save when ReplaceFileW returns false (virtual drive / Google Drive path), for both smaller and larger outputs', async () => {
    const shrinkFile = path.join(folder, 'shrink.jpg');
    const growFile = path.join(folder, 'grow.jpg');
    const origShrink = syntheticJpeg(4000, 3000, 2048);
    const smallOut = syntheticJpeg(2000, 1500, 64);
    const origGrow = syntheticJpeg(2000, 1500, 32);
    const bigOut = syntheticJpeg(2000, 1500, 4096);
    fs.writeFileSync(shrinkFile, origShrink);
    fs.writeFileSync(growFile, origGrow);
    const oldTime = new Date('2024-03-15T08:09:10.000Z');
    fs.utimesSync(shrinkFile, oldTime, oldTime);

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      const bytes =
        req.targetWidth === 2000 && req.quality === 66 ? smallOut : bigOut;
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

    const item1: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'shrink.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };
    const item2: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'grow.jpg', process.platform)),
      media: { writeKind: 'image', width: 2000, height: 1500 },
    };

    let replaceAttempts = 0;
    const saveWithFallback = (
      file: string,
      bytes: Uint8Array,
      saving?: Parameters<typeof realSaveFile>[2],
    ) =>
      realSaveFile(file, bytes, {
        ...saving,
        replaceFile: async () => {
          replaceAttempts++;
          return false;
        },
        heldRetries,
      });

    const outcomeShrink = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item1],
      existingRelatives: ['shrink.jpg', 'grow.jpg'],
      config: makeConfig({ width: 2000, height: 2000, quality: 66 }),
      platform: process.platform,
      broker,
      saveFile: saveWithFallback,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });
    assert.strictEqual(outcomeShrink.succeeded, 1);
    assert.strictEqual(outcomeShrink.failed, 0);
    assert.ok(replaceAttempts >= 1);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(shrinkFile)),
      smallOut,
    );
    assert.ok(
      Math.abs(fs.statSync(shrinkFile).mtimeMs - oldTime.getTime()) < 2000,
    );

    const outcomeGrow = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item2],
      existingRelatives: ['shrink.jpg', 'grow.jpg'],
      config: makeConfig({ mode: 'keepSize', quality: 95 }),
      platform: process.platform,
      broker,
      saveFile: saveWithFallback,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });
    assert.strictEqual(outcomeGrow.succeeded, 1);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(growFile)), bigOut);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('refuses format-changing Overwrite on a read-only source without creating target, while allowing Save copy from a read-only source', async () => {
    const roPng = path.join(folder, 'locked.png');
    const origBytes = syntheticPng(2000, 1500);
    const outJpg = syntheticJpeg(1000, 750, 96);
    fs.writeFileSync(roPng, origBytes);
    fs.chmodSync(roPng, 0o444);

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      broker.handleRendered(p, {
        type: 'changeImageRendered',
        tab: req.tab,
        requestId: req.requestId,
        ok: true,
        bytes: outJpg,
        width: 1000,
        height: 750,
      });
    });

    const item: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'locked.png', process.platform)),
      media: { writeKind: 'image', width: 2000, height: 1500 },
    };

    const overwriteOutcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['locked.png'],
      config: makeConfig({
        width: 1000,
        height: 1000,
        format: 'jpeg',
        outputMode: 'overwrite',
      }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    if (process.getuid?.() !== 0) {
      assert.strictEqual(overwriteOutcome.succeeded, 0);
      assert.strictEqual(overwriteOutcome.failed, 1);
      assert.strictEqual(fs.existsSync(path.join(folder, 'locked.jpg')), false);
      assert.deepStrictEqual(new Uint8Array(fs.readFileSync(roPng)), origBytes);
    }

    const copyOutcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['locked.png'],
      config: makeConfig({
        width: 1000,
        height: 1000,
        format: 'jpeg',
        outputMode: 'copy',
        suffix: '-small',
      }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(copyOutcome.succeeded, 1);
    assert.strictEqual(copyOutcome.failed, 0);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(path.join(folder, 'locked-small.jpg'))),
      outJpg,
    );
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(roPng)), origBytes);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('aborts format-changing Overwrite without creating target or deleting source when source is edited mid-resize', async () => {
    const srcPng = path.join(folder, 'race.png');
    const origBytes = syntheticPng(2000, 1500);
    const editedBytes = syntheticPng(2000, 1500);
    editedBytes[editedBytes.length - 1] = 0x7f;
    const outJpg = syntheticJpeg(1000, 750, 80);
    fs.writeFileSync(srcPng, origBytes);
    fs.utimesSync(
      srcPng,
      new Date('2024-01-01T00:00:00Z'),
      new Date('2024-01-01T00:00:00Z'),
    );

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      fs.writeFileSync(srcPng, editedBytes);
      broker.handleRendered(p, {
        type: 'changeImageRendered',
        tab: req.tab,
        requestId: req.requestId,
        ok: true,
        bytes: outJpg,
        width: 1000,
        height: 750,
      });
    });

    const item: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'race.png', process.platform)),
      media: { writeKind: 'image', width: 2000, height: 1500 },
    };

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['race.png'],
      config: makeConfig({
        width: 1000,
        height: 1000,
        format: 'jpeg',
        outputMode: 'overwrite',
      }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, 1);
    assert.strictEqual(fs.existsSync(path.join(folder, 'race.jpg')), false);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(srcPng)),
      editedBytes,
    );
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('does not resurrect a source deleted mid-resize in same-path Overwrite', async () => {
    const file = path.join(folder, 'vanished.jpg');
    fs.writeFileSync(file, syntheticJpeg(4000, 3000, 200));

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      fs.unlinkSync(file);
      broker.handleRendered(p, {
        type: 'changeImageRendered',
        tab: req.tab,
        requestId: req.requestId,
        ok: true,
        bytes: syntheticJpeg(2000, 1500, 80),
        width: 2000,
        height: 1500,
      });
    });

    const item: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'vanished.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['vanished.jpg'],
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, 1);
    assert.strictEqual(fs.existsSync(file), false);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('refuses to clobber a target file created concurrently before Save copy or format-change Overwrite commits', async () => {
    const srcPng = path.join(folder, 'collide.png');
    const targetJpg = path.join(folder, 'collide.jpg');
    const origPng = syntheticPng(2000, 1500);
    const newcomer = syntheticJpeg(100, 100, 40);
    fs.writeFileSync(srcPng, origPng);

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      fs.writeFileSync(targetJpg, newcomer);
      broker.handleRendered(p, {
        type: 'changeImageRendered',
        tab: req.tab,
        requestId: req.requestId,
        ok: true,
        bytes: syntheticJpeg(1000, 750, 90),
        width: 1000,
        height: 750,
      });
    });

    const item: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'collide.png', process.platform)),
      media: { writeKind: 'image', width: 2000, height: 1500 },
    };

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['collide.png'],
      config: makeConfig({
        width: 1000,
        height: 1000,
        format: 'jpeg',
        outputMode: 'overwrite',
      }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, 1);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(targetJpg)),
      newcomer,
    );
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(srcPng)), origPng);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('cleans up both temp image and _exiftool_tmp sibling when copyMetadata throws, leaving source intact', async () => {
    const file = path.join(folder, 'meta-crash.jpg');
    const origBytes = syntheticJpeg(4000, 3000, 300);
    fs.writeFileSync(file, origBytes);

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      broker.handleRendered(p, {
        type: 'changeImageRendered',
        tab: req.tab,
        requestId: req.requestId,
        ok: true,
        bytes: syntheticJpeg(2000, 1500, 80),
        width: 2000,
        height: 1500,
      });
    });

    const item: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'meta-crash.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['meta-crash.jpg'],
      config: makeConfig({ width: 2000, height: 2000, keepMetadata: true }),
      platform: process.platform,
      broker,
      mediaMetadata: {
        read: async () => new Map(),
        writeDate: async () => undefined,
        copyMetadata: async (_src, target) => {
          fs.writeFileSync(`${target}_exiftool_tmp`, 'partial');
          throw new Error('simulated ExifTool crash');
        },
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, 1);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(file)), origBytes);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('preserves hard-linked photo inode when overwriting in place via saveFile', async () => {
    const fileA = path.join(folder, 'album-a.jpg');
    const fileB = path.join(folder, 'album-b.jpg');
    const origBytes = syntheticJpeg(4000, 3000, 500);
    const outBytes = syntheticJpeg(2000, 1500, 100);
    fs.writeFileSync(fileA, origBytes);
    fs.linkSync(fileA, fileB);
    const inoBefore = fs.lstatSync(fileA, { bigint: true }).ino;

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      broker.handleRendered(p, {
        type: 'changeImageRendered',
        tab: req.tab,
        requestId: req.requestId,
        ok: true,
        bytes: outBytes,
        width: 2000,
        height: 1500,
      });
    });

    const item: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'album-a.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['album-a.jpg', 'album-b.jpg'],
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 1);
    assert.strictEqual(fs.lstatSync(fileA, { bigint: true }).ino, inoBefore);
    assert.strictEqual(fs.lstatSync(fileB, { bigint: true }).ino, inoBefore);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(fileA)), outBytes);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(fileB)), outBytes);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('records date warning and touched relative honestly when setTimes fails after same-path saveFile already committed', async () => {
    const file = path.join(folder, 'times-fail.jpg');
    const outBytes = syntheticJpeg(2000, 1500, 90);
    fs.writeFileSync(file, syntheticJpeg(4000, 3000, 300));

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      broker.handleRendered(p, {
        type: 'changeImageRendered',
        tab: req.tab,
        requestId: req.requestId,
        ok: true,
        bytes: outBytes,
        width: 2000,
        height: 1500,
      });
    });

    const item: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'times-fail.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['times-fail.jpg'],
      config: makeConfig({ width: 2000, height: 2000, keepDates: true }),
      platform: process.platform,
      broker,
      setTimes: async () => {
        throw new Error('simulated EPERM on timestamp');
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 1);
    assert.strictEqual(outcome.failed, 0);
    assert.strictEqual(outcome.dateWarnings, 1);
    assert.deepStrictEqual(outcome.touched, ['times-fail.jpg']);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(file)), outBytes);
    const notice = changeImagesNotice(outcome);
    assert.strictEqual(notice?.level, 'error');
    assert.ok(
      typeof notice?.message === 'string' &&
        notice.message.includes('could not restore dates'),
    );
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('refuses to follow symlinks in both inspectChangeFile planning and broker/runChangeImages execution', async () => {
    const realTarget = path.join(folder, 'real-target.jpg');
    const linkFile = path.join(folder, 'linked-photo.jpg');
    const targetBytes = syntheticJpeg(4000, 3000, 250);
    fs.writeFileSync(realTarget, targetBytes);

    let symlinkCreated = false;
    try {
      fs.symlinkSync(realTarget, linkFile, 'file');
      symlinkCreated = true;
    } catch {
      symlinkCreated = false;
    }
    if (!symlinkCreated) {
      return;
    }

    const inspected = await inspectChangeFile(
      folder,
      'linked-photo.jpg',
      process.platform,
    );
    assert.strictEqual(inspected.symlink, true);

    const broker = new ChangeImageBroker();
    let servedStatus: number | undefined;
    const page = makeFakePage((req, p) => {
      void broker.serve(new URL(`app://host${req.url}`)).then((resp) => {
        servedStatus = resp.status;
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: false,
          error: `status ${resp.status}`,
        });
      });
    });

    const forgedItem: ChangeFileInfo = {
      ...inspected,
      symlink: false,
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [forgedItem],
      existingRelatives: ['linked-photo.jpg', 'real-target.jpg'],
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, 1);
    assert.strictEqual(servedStatus, undefined);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(realTarget)),
      targetBytes,
    );
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('preserves original untouched when saveFile fails (e.g. ENOSPC) and continues remaining files in batch', async () => {
    const fileA = path.join(folder, 'a-fail.jpg');
    const fileB = path.join(folder, 'b-ok.jpg');
    const origA = syntheticJpeg(4000, 3000, 300);
    const origB = syntheticJpeg(4000, 3000, 300);
    const outBytes = syntheticJpeg(2000, 1500, 80);
    fs.writeFileSync(fileA, origA);
    fs.writeFileSync(fileB, origB);

    const broker = new ChangeImageBroker();
    const page = makeFakePage((req, p) => {
      broker.handleRendered(p, {
        type: 'changeImageRendered',
        tab: req.tab,
        requestId: req.requestId,
        ok: true,
        bytes: outBytes,
        width: 2000,
        height: 1500,
      });
    });

    const itemA: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'a-fail.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };
    const itemB: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'b-ok.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };

    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [itemA, itemB],
      existingRelatives: ['a-fail.jpg', 'b-ok.jpg'],
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      saveFile: async (target, bytes, saving) => {
        if (target === fileA) {
          throw Object.assign(new Error('ENOSPC: no space left on device'), {
            code: 'ENOSPC',
          });
        }
        return realSaveFile(target, bytes, saving);
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 1);
    assert.strictEqual(outcome.failed, 1);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(fileA)), origA);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(fileB)), outBytes);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });
});
