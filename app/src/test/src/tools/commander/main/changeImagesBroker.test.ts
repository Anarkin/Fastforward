import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { KeptBeside } from '../../../../../lib/main/fileSaving';
import { plainOf } from '../../../../../lib/shared/sentences';
import type { Page } from '../../../../../shell/main/toolContract';
import { ChangeCommands } from '../../../../../tools/commander/main/changeCommands';
import { ChangeImageBroker } from '../../../../../tools/commander/main/changeImageBroker';
import {
  changeImagesNotice,
  runChangeImages,
} from '../../../../../tools/commander/main/changeImages';
import { inspectChangeFile } from '../../../../../tools/commander/main/changeInspection';
import { newPane, Sides } from '../../../../../tools/commander/main/sides';
import type { ChangeFileInfo } from '../../../../../tools/commander/shared/changeFiles';
import { changeImageUrl } from '../../../../../tools/commander/shared/imagePlan';
import type { CommanderToWebview } from '../../../../../tools/commander/shared/protocol';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import {
  makeConfig,
  makeFakePage,
  syntheticJpeg,
  syntheticPng,
  tempArtifacts,
} from './changeImageFixtures';
import { fakeShell } from './fakeShell';

suite('Image broker TOCTOU, hard links, stranded saves, and lifecycle', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('change-images-broker');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('broker.serve returns 404 when a regular file is swapped to a symlink or edited mid-flight', async () => {
    const source = path.join(folder, 'photo.jpg');
    const secret = path.join(folder, 'secret.jpg');
    const origBytes = syntheticJpeg(4000, 3000, 200);
    const secretBytes = syntheticJpeg(4000, 3000, 300);
    fs.writeFileSync(source, origBytes);
    fs.writeFileSync(secret, secretBytes);

    let symlinkSupported = false;
    const probeLink = path.join(folder, 'probe.link');
    try {
      fs.symlinkSync(secret, probeLink, 'file');
      fs.unlinkSync(probeLink);
      symlinkSupported = true;
    } catch {
      symlinkSupported = false;
    }

    const broker = new ChangeImageBroker();
    let servedStatus = 0;
    const { page } = makeFakePage((req, p) => {
      if (symlinkSupported) {
        fs.unlinkSync(source);
        fs.symlinkSync(secret, source, 'file');
      } else {
        fs.writeFileSync(source, secretBytes);
      }
      void broker.serve(new URL(`app://host${req.url}`)).then((resp) => {
        servedStatus = resp.status;
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: false,
          error: `http ${resp.status}`,
        });
      });
    });

    const item: ChangeFileInfo = {
      ...(await inspectChangeFile(folder, 'photo.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['photo.jpg', 'secret.jpg'],
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(servedStatus, 404);
    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, 1);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(secret)),
      secretBytes,
    );
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('processes only one link when two hard links to the same inode appear in one Overwrite batch', async () => {
    const fileA = path.join(folder, 'a.jpg');
    const fileB = path.join(folder, 'b.jpg');
    const origBytes = syntheticJpeg(4000, 3000, 300);
    const outBytes = syntheticJpeg(2000, 1500, 80);
    fs.writeFileSync(fileA, origBytes);
    fs.linkSync(fileA, fileB);

    const broker = new ChangeImageBroker();
    let renderCalls = 0;
    const { page } = makeFakePage((req, p) => {
      renderCalls++;
      setTimeout(() => {
        broker.handleRendered(p, {
          type: 'changeImageRendered',
          tab: req.tab,
          requestId: req.requestId,
          ok: true,
          bytes: outBytes,
          width: 2000,
          height: 1500,
        });
      }, 10);
    });

    const items: ChangeFileInfo[] = await Promise.all(
      ['a.jpg', 'b.jpg'].map(async (name) => ({
        ...(await inspectChangeFile(folder, name, process.platform)),
        media: { writeKind: 'image' as const, width: 4000, height: 3000 },
      })),
    );
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items,
      existingRelatives: ['a.jpg', 'b.jpg'],
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(renderCalls, 1);
    assert.strictEqual(outcome.succeeded, 1);
    assert.strictEqual(outcome.failed, 1);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(fileA)), outBytes);
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(fileB)), outBytes);
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('reports KeptBeside stranded files clearly in outcome and notice', async () => {
    const file = path.join(folder, 'stranded.jpg');
    const beside = path.join(folder, '.stranded.jpg.saving-abc123');
    fs.writeFileSync(file, syntheticJpeg(4000, 3000, 200));
    const outBytes = syntheticJpeg(2000, 1500, 80);

    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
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
      ...(await inspectChangeFile(folder, 'stranded.jpg', process.platform)),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['stranded.jpg'],
      config: makeConfig({ width: 2000, height: 2000 }),
      platform: process.platform,
      broker,
      saveFile: async () => {
        fs.writeFileSync(beside, outBytes);
        throw new KeptBeside(beside, new Error('simulated EIO'));
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(outcome.succeeded, 0);
    assert.strictEqual(outcome.failed, 1);
    assert.deepStrictEqual(outcome.stranded, ['.stranded.jpg.saving-abc123']);
    const notice = changeImagesNotice(outcome);
    assert.strictEqual(notice?.level, 'error');
    assert.ok(
      notice !== undefined &&
        plainOf(notice.message).includes('.stranded.jpg.saving-abc123'),
    );
  });

  test('ChangeImageBroker rejects on timeout, cancelPage, and disposed page', async () => {
    const file = path.join(folder, 'hang.jpg');
    fs.writeFileSync(file, syntheticJpeg(400, 300));

    const fastBroker = new ChangeImageBroker(25);
    const { page } = makeFakePage();
    await assert.rejects(
      fastBroker.request(
        page,
        {
          tab: 't1',
          sourceFull: file,
          sourceMime: 'image/jpeg',
          expectedSourceWidth: 400,
          expectedSourceHeight: 300,
          targetWidth: 200,
          targetHeight: 150,
          mimeType: 'image/jpeg',
        },
        new AbortController().signal,
      ),
      /timed out/i,
    );

    const cancelBroker = new ChangeImageBroker(5000);
    const pending = cancelBroker.request(
      page,
      {
        tab: 't1',
        sourceFull: file,
        sourceMime: 'image/jpeg',
        expectedSourceWidth: 400,
        expectedSourceHeight: 300,
        targetWidth: 200,
        targetHeight: 150,
        mimeType: 'image/jpeg',
      },
      new AbortController().signal,
    );
    cancelBroker.cancelPage(page);
    await assert.rejects(pending, { name: 'AbortError' });

    const disposedPage = { ...page, disposed: true };
    await assert.rejects(
      cancelBroker.request(
        disposedPage,
        {
          tab: 't1',
          sourceFull: file,
          sourceMime: 'image/jpeg',
          expectedSourceWidth: 400,
          expectedSourceHeight: 300,
          targetWidth: 200,
          targetHeight: 150,
          mimeType: 'image/jpeg',
        },
        new AbortController().signal,
      ),
      { name: 'AbortError' },
    );
  });

  test('format-changing Overwrite reports failure when removing source fails after target creation', async () => {
    const srcPng = path.join(folder, 'keep-me.png');
    const outJpg = syntheticJpeg(1000, 750, 90);
    fs.writeFileSync(srcPng, syntheticPng(2000, 1500));

    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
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
      ...(await inspectChangeFile(folder, 'keep-me.png', process.platform)),
      media: { writeKind: 'image', width: 2000, height: 1500 },
    };

    const origUnlink = fs.promises.unlink;
    fs.promises.unlink = async (target) => {
      if (String(target) === srcPng) {
        throw Object.assign(new Error('denied'), { code: 'EPERM' });
      }
      return origUnlink(target);
    };
    try {
      const outcome = await runChangeImages({
        folder,
        tab: 't1',
        page,
        items: [item],
        existingRelatives: ['keep-me.png'],
        config: makeConfig({
          width: 1000,
          height: 1000,
          format: 'jpeg',
          outputMode: 'overwrite',
        }),
        platform: 'linux',
        broker,
        signal: new AbortController().signal,
        onProgress: () => undefined,
      });
      assert.strictEqual(outcome.succeeded, 0);
      assert.strictEqual(outcome.failed, 1);
      assert.deepStrictEqual(outcome.moved, []);
      assert.deepStrictEqual(outcome.touched, ['keep-me.jpg']);
      assert.ok(fs.existsSync(path.join(folder, 'keep-me.jpg')));
      assert.ok(fs.existsSync(srcPng));
    } finally {
      fs.promises.unlink = origUnlink;
    }
  });

  test('ChangeCommands persists lastImageConfig and recentImages, blocks apply while mediaPending, and enforces single-use tab-scoped tokens', async () => {
    const file = path.join(folder, 'iphone.jpg');
    const origBytes = syntheticJpeg(4000, 3000, 400);
    const smallBytes = syntheticJpeg(2000, 1500, 100);
    fs.writeFileSync(file, origBytes);

    const storeMap = new Map<string, unknown>();
    const sides = new Sides();
    const left = newPane(folder);
    const right = newPane(folder);
    left.entries = [
      {
        name: 'iphone.jpg',
        folder: false,
        link: false,
        hidden: false,
        size: origBytes.byteLength,
        modified: Date.now(),
      },
    ];
    sides.panes.set('tab-1', { left, right, active: 'left' });

    let commands: ChangeCommands;
    const sent: CommanderToWebview[] = [];
    let servedUrl = '';
    let firstStatus = 0;
    let secondStatus = 0;
    let wrongTabStatus = 0;
    let servedBytes: Uint8Array | undefined;
    let serveFailure: unknown;
    const page: Page = {
      disposed: false,
      post: (envelope) => {
        if (envelope.type === 'tool' && envelope.tool === 'commander') {
          sent.push(envelope.message);
          if (envelope.message.type === 'changeImageRenderRequest') {
            const req = envelope.message;
            servedUrl = req.url;
            const parsedToken = new URL(
              `app://host${req.url}`,
            ).searchParams.get('token');
            void (async () => {
              try {
                const wrong = await commands.serveImage(
                  new URL(
                    `app://host${changeImageUrl('other-tab', parsedToken ?? '')}`,
                  ),
                );
                wrongTabStatus = wrong.status;
                const resp = await commands.serveImage(
                  new URL(`app://host${req.url}`),
                );
                firstStatus = resp.status;
                servedBytes = new Uint8Array(await resp.arrayBuffer());
                const replay = await commands.serveImage(
                  new URL(`app://host${req.url}`),
                );
                secondStatus = replay.status;
              } catch (error) {
                serveFailure = error;
              } finally {
                commands.handleImageRendered(page, {
                  type: 'changeImageRendered',
                  tab: req.tab,
                  requestId: req.requestId,
                  ok: serveFailure === undefined,
                  bytes: smallBytes,
                  width: 2000,
                  height: 1500,
                });
              }
            })();
          }
        }
      },
    };
    sides.shown.set(page, { tab: 'tab-1', watching: new Map() });
    const hostShell = fakeShell(page);

    let releaseMedia: (() => void) | undefined;
    const mediaReady = new Promise<void>((resolve) => {
      releaseMedia = resolve;
    });

    commands = new ChangeCommands(
      {
        platform: process.platform,
        store: {
          get: (key) => storeMap.get(key),
          update: async (key, value) => {
            storeMap.set(key, value);
          },
        },
        mediaMetadata: {
          read: async (paths) => {
            await mediaReady;
            return new Map(
              paths.map((p) => [
                p,
                { writeKind: 'image', width: 4000, height: 3000 },
              ]),
            );
          },
          writeDate: async () => undefined,
          copyMetadata: async () => undefined,
        },
      },
      sides,
      {
        shell: () => hostShell.shell,
        list: async () => undefined,
        renameSearched: () => undefined,
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 'tab-1',
      side: 'left',
      folder,
      names: ['iphone.jpg'],
      initialTab: 'images',
    });

    const chosen = makeConfig({ width: 2000, height: 2000, quality: 66 });
    await commands.applyImages(page, {
      type: 'applyChangeImages',
      tab: 'tab-1',
      relatives: ['iphone.jpg'],
      config: chosen,
    });
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(file)), origBytes);

    releaseMedia?.();
    await hostShell.settled();

    await commands.applyImages(page, {
      type: 'applyChangeImages',
      tab: 'tab-1',
      relatives: ['iphone.jpg'],
      config: chosen,
    });
    await hostShell.settled();

    assert.strictEqual(serveFailure, undefined);
    assert.strictEqual(wrongTabStatus, 404);
    assert.strictEqual(firstStatus, 200);
    assert.strictEqual(secondStatus, 404);
    assert.deepStrictEqual(servedBytes, origBytes);
    assert.strictEqual(
      (await commands.serveImage(new URL(`app://host${servedUrl}`))).status,
      404,
    );
    assert.deepStrictEqual(new Uint8Array(fs.readFileSync(file)), smallBytes);
    assert.deepStrictEqual(storeMap.get('lastImageConfig'), chosen);
    assert.deepStrictEqual(storeMap.get('recentImages'), [chosen]);
    assert.ok(
      hostShell.notices.some(
        (n) =>
          n.level === 'info' &&
          typeof n.message === 'string' &&
          n.message.includes('Resized 1 image') &&
          n.message.includes('saved'),
      ),
    );
    assert.ok(sent.some((m) => m.type === 'changeFilesUpdated'));
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('retries injected renameFile on transient Windows EBUSY during Save copy', async () => {
    const src = path.join(folder, 'retry.jpg');
    const outBytes = syntheticJpeg(2000, 1500, 90);
    fs.writeFileSync(src, syntheticJpeg(4000, 3000, 200));

    const broker = new ChangeImageBroker();
    const { page } = makeFakePage((req, p) => {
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
      ...(await inspectChangeFile(folder, 'retry.jpg', 'win32')),
      media: { writeKind: 'image', width: 4000, height: 3000 },
    };

    let moveAttempts = 0;
    const outcome = await runChangeImages({
      folder,
      tab: 't1',
      page,
      items: [item],
      existingRelatives: ['retry.jpg'],
      config: makeConfig({
        width: 2000,
        height: 2000,
        outputMode: 'copy',
        suffix: '-small',
        keepMetadata: false,
      }),
      platform: 'win32',
      broker,
      renameFile: async (from, to) => {
        moveAttempts++;
        if (moveAttempts < 3) {
          throw Object.assign(new Error('resource busy'), { code: 'EBUSY' });
        }
        await fs.promises.rename(from, to);
      },
      signal: new AbortController().signal,
      onProgress: () => undefined,
    });

    assert.strictEqual(moveAttempts, 3);
    assert.strictEqual(outcome.succeeded, 1);
    assert.strictEqual(outcome.failed, 0);
    assert.deepStrictEqual(
      new Uint8Array(fs.readFileSync(path.join(folder, 'retry-small.jpg'))),
      outBytes,
    );
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });

  test('ChangeCommands.cancelPage aborts the entire active batch so sibling workers stop cleanly on page reload', async () => {
    const names = ['1.jpg', '2.jpg', '3.jpg', '4.jpg'];
    const origBytes = syntheticJpeg(4000, 3000, 250);
    const outBytes = syntheticJpeg(2000, 1500, 80);
    for (const name of names) {
      fs.writeFileSync(path.join(folder, name), origBytes);
    }

    const sides = new Sides();
    const left = newPane(folder);
    const right = newPane(folder);
    left.entries = names.map((name) => ({
      name,
      folder: false,
      link: false,
      hidden: false,
      size: origBytes.byteLength,
      modified: Date.now(),
    }));
    sides.panes.set('tab-1', { left, right, active: 'left' });

    let commands: ChangeCommands;
    const renderRequests: string[] = [];
    const secondStarted = Promise.withResolvers<void>();
    const metaHold = Promise.withResolvers<void>();
    let copyCalls = 0;

    const page: Page = {
      disposed: false,
      post: (envelope) => {
        if (
          envelope.type === 'tool' &&
          envelope.tool === 'commander' &&
          envelope.message.type === 'changeImageRenderRequest'
        ) {
          const req = envelope.message;
          renderRequests.push(req.requestId);
          if (renderRequests.length === 1) {
            commands.handleImageRendered(page, {
              type: 'changeImageRendered',
              tab: req.tab,
              requestId: req.requestId,
              ok: true,
              bytes: outBytes,
              width: 2000,
              height: 1500,
            });
          } else if (renderRequests.length === 2) {
            secondStarted.resolve();
          }
        }
      },
    };
    sides.shown.set(page, { tab: 'tab-1', watching: new Map() });
    const hostShell = fakeShell(page);

    commands = new ChangeCommands(
      {
        platform: process.platform,
        store: {
          get: () => undefined,
          update: async () => undefined,
        },
        mediaMetadata: {
          read: async (paths) =>
            new Map(
              paths.map((p) => [
                p,
                { writeKind: 'image', width: 4000, height: 3000 },
              ]),
            ),
          writeDate: async () => undefined,
          copyMetadata: async (_src, _target, _size, signal) => {
            copyCalls++;
            await metaHold.promise;
            if (signal?.aborted) {
              throw Object.assign(new Error('aborted'), { name: 'AbortError' });
            }
          },
        },
      },
      sides,
      {
        shell: () => hostShell.shell,
        list: async () => undefined,
        renameSearched: () => undefined,
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 'tab-1',
      side: 'left',
      folder,
      names,
      initialTab: 'images',
    });
    await hostShell.settled();

    const applying = commands.applyImages(page, {
      type: 'applyChangeImages',
      tab: 'tab-1',
      relatives: names,
      config: makeConfig({ width: 2000, height: 2000, keepMetadata: true }),
    });

    await secondStarted.promise;
    commands.cancelPage(page);
    metaHold.resolve();
    await applying;

    assert.strictEqual(renderRequests.length, 2);
    assert.strictEqual(copyCalls, 1);
    for (const name of names) {
      assert.deepStrictEqual(
        new Uint8Array(fs.readFileSync(path.join(folder, name))),
        origBytes,
      );
    }
    assert.deepStrictEqual(tempArtifacts(folder), []);
  });
});
