import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { plainOf, sentence } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import {
  CaptureTool,
  type OverlayHandlers,
} from '../../../../../tools/capture/main/tool';

import { createHarness } from './captureToolFixtures';

const settled = () => new Promise((resolve) => setTimeout(resolve, 0));

async function recordingOf(
  more: Partial<ConstructorParameters<typeof CaptureTool>[0]> = {},
) {
  const files = new Map<string, Uint8Array>();
  const notices: string[] = [];
  const viewed: string[] = [];
  const given: { handlers?: OverlayHandlers; stops: number; closed: number } = {
    stops: 0,
    closed: 0,
  };
  const tool = new CaptureTool({
    settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
    hotkey: undefined,
    openOverlay: (handlers) => {
      given.handlers = handlers;
      return Promise.resolve({
        overlay: {
          startRecording: () => undefined,
          requestStop: () => {
            given.stops += 1;
          },
          close: () => {
            given.closed += 1;
          },
        },
        captureImage: () => Promise.resolve(new Uint8Array()),
      });
    },
    saveFolder: () => path.resolve('/gone'),
    otherFolders: () => [path.resolve('/downloads'), path.resolve('/temp')],
    ensureFolder: () => Promise.resolve(),
    exists: () => Promise.resolve(false),
    saveFile: (file, bytes) => {
      files.set(file, new Uint8Array(bytes));
      return Promise.resolve();
    },
    focusApp: () => Promise.resolve(),
    openInPaint: () => Promise.resolve(),
    log: { info: () => undefined, warn: () => undefined },
    now: () => new Date(2026, 0, 12, 19, 57, 52),
    stopTimeoutMs: 20,
    ...more,
  });
  tool.attach({
    notice: ({ message }) => notices.push(plainOf(message)),
    openView: (file) => {
      viewed.push(file);
      return Promise.resolve();
    },
  });
  await tool.trigger();
  const { handlers } = given;
  assert.ok(handlers);
  handlers.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
  handlers.onVideoChunk(new Uint8Array([1, 2]));
  handlers.onVideoChunk(new Uint8Array([3]));
  return { tool, handlers, files, notices, viewed, given };
}

const at = (folder: string, extension = 'mp4') =>
  path.join(path.resolve(folder), `2026-01-12--19-57-52.${extension}`);

suite('Recordings of the capture tool', () => {
  test('saves what was recorded as the encoder fails, the recording never ends once stopped or its window closes, telling why it ended, as minutes of it were dropped', async () => {
    for (const [reason, end] of [
      [
        'Encoder lost',
        async ({ handlers }) => handlers.onVideoFailed('Encoder lost'),
      ],
      [
        strings.capture.videoStopTimedOut,
        async ({ tool }) => {
          await tool.trigger();
          await new Promise((resolve) => setTimeout(resolve, 60));
        },
      ],
      [
        strings.capture.overlayLost,
        async ({ handlers }) => handlers.onClosed(),
      ],
    ] satisfies readonly (readonly [
      string,
      (from: Awaited<ReturnType<typeof recordingOf>>) => Promise<void>,
    ])[]) {
      const recorded = await recordingOf();
      await end(recorded);
      await settled();
      assert.deepStrictEqual(
        [...recorded.files],
        [[at('/gone'), new Uint8Array([1, 2, 3])]],
      );
      assert.deepStrictEqual(recorded.notices, [
        strings.capture.videoEndedEarly(reason),
      ]);
      assert.deepStrictEqual(recorded.viewed, [at('/gone')]);
    }
  });

  test('tells that a recording ended for its size', async () => {
    const recorded = await recordingOf({ maxRecordingBytes: 3 });
    assert.strictEqual(recorded.given.stops, 1);
    recorded.handlers.onVideoDone('mp4');
    await settled();
    assert.strictEqual(recorded.files.size, 1);
    assert.deepStrictEqual(recorded.notices, [
      strings.capture.videoEndedEarly(strings.capture.videoLimitReached(3)),
    ]);
  });

  test('keeps a recording in another folder when its own takes no file, saying where, and tells of the first failure when none does', async () => {
    const files: string[] = [];
    const refusing = (refused: readonly string[]) => ({
      saveFile: (file: string) => {
        if (refused.includes(path.dirname(file))) {
          return Promise.reject(new Error('No room'));
        }
        files.push(file);
        return Promise.resolve();
      },
    });
    const folders = ['/gone', '/downloads', '/temp'].map((each) =>
      path.resolve(each),
    );
    const moved = await recordingOf(refusing(folders.slice(0, 2)));
    moved.handlers.onVideoDone('webm');
    await settled();
    assert.deepStrictEqual(files, [at('/temp', 'webm')]);
    assert.deepStrictEqual(moved.viewed, files);
    assert.deepStrictEqual(moved.notices, [
      plainOf(
        strings.capture.videoSavedElsewhere(
          at('/gone', 'webm'),
          sentence`No room`,
          at('/temp', 'webm'),
        ),
      ),
    ]);

    const lost = await recordingOf(refusing(folders));
    lost.handlers.onVideoDone('mp4');
    await settled();
    assert.strictEqual(files.length, 1);
    assert.deepStrictEqual(lost.viewed, []);
    assert.deepStrictEqual(lost.notices, [
      plainOf(
        strings.capture.couldNotSaveVideo(at('/gone'), sentence`No room`),
      ),
    ]);
  });

  test('says before quitting that the screen is recorded, and quitting waits for the recording to end and be saved, opening nothing', async () => {
    const saving = Promise.withResolvers<void>();
    const files: string[] = [];
    const { tool, handlers, given, viewed } = await recordingOf({
      saveFile: async (file) => {
        await saving.promise;
        files.push(file);
      },
    });
    assert.strictEqual(tool.quitNote(), strings.messages.quitEndsRecording);
    let waited = false;
    const waiting = tool.quitWaits().then(() => {
      waited = true;
    });
    assert.strictEqual(given.stops, 1);
    handlers.onVideoDone('mp4');
    await settled();
    assert.strictEqual(waited, false);
    saving.resolve();
    await waiting;
    assert.deepStrictEqual(files, [at('/gone')]);
    assert.deepStrictEqual(viewed, []);
    assert.strictEqual(tool.quitNote(), undefined);
  });

  test('saves what was recorded as every window closes without asking, as the system ends, and the app waits for it before it ends', async () => {
    const { tool, files, given, viewed } = await recordingOf();
    tool.closeActive();
    assert.strictEqual(given.closed, 1);
    await tool.quitWaits();
    assert.deepStrictEqual([...files.keys()], [at('/gone')]);
    assert.deepStrictEqual(viewed, []);
  });

  test('ends a recording once its shortcut is turned off or the new one is taken, as no key was left to stop it, and tells of a shortcut the user chose that does not work', async () => {
    for (const next of [
      { enabled: false, shortcut: 'Ctrl+Í' },
      { enabled: true, shortcut: 'Ctrl+F12' },
    ]) {
      const h = createHarness();
      h.tool.start();
      await settled();
      await h.tool.trigger();
      h.handlers()?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
      h.setHotkeyAccepts(false);
      h.setSettings(next);
      h.tool.reloadSettings();
      await settled();
      assert.strictEqual(h.stopRequestedCount(), 1);
      assert.deepStrictEqual(
        h.notices.map(({ message }) => plainOf(message)),
        next.enabled
          ? [plainOf(strings.capture.shortcutFailed('Ctrl+F12'))]
          : [],
      );
    }
  });

  test('tells nothing but the log where the default shortcut has no key', async () => {
    const h = createHarness();
    h.setHotkeyAccepts(false);
    h.tool.start();
    await settled();
    assert.deepStrictEqual(h.notices, []);
    assert.strictEqual(h.infos.length, 1);
  });

  test('notes in the log where a recording was kept, or that it is lost, when its folder takes none as the app quits, as nothing said so', async () => {
    for (const [takes, kept] of [
      [1, at('/downloads')],
      [3, undefined],
    ] as const) {
      const warnings: string[] = [];
      let tried = 0;
      const recorded = await recordingOf({
        log: { info: () => undefined, warn: (line) => warnings.push(line) },
        saveFile: () =>
          ++tried <= takes
            ? Promise.reject(new Error('Unplugged'))
            : Promise.resolve(),
      });
      recorded.tool.quit();
      await settled();
      await settled();
      assert.ok(
        warnings.includes(
          strings.log.recordingNotSaved(at('/gone'), kept, 'Unplugged'),
        ),
        warnings.join('\n'),
      );
    }
  });

  test('does not evaluate fallback folders when primary save succeeds and resolves quitWaits even if folder lookup throws', async () => {
    let otherLookups = 0;
    const primaryOk = await recordingOf({
      otherFolders: () => {
        otherLookups += 1;
        throw new Error('No XDG downloads');
      },
    });
    primaryOk.handlers.onVideoDone('mp4');
    await settled();
    assert.strictEqual(otherLookups, 0);
    assert.strictEqual(primaryOk.files.size, 1);

    const fallbackOk = await recordingOf({
      saveFolder: () => {
        throw new Error('Primary unavailable');
      },
    });
    fallbackOk.handlers.onVideoDone('mp4');
    await settled();
    assert.deepStrictEqual([...fallbackOk.files.keys()], [at('/downloads')]);
    assert.deepStrictEqual(fallbackOk.viewed, [at('/downloads')]);

    const throwing = await recordingOf({
      saveFolder: () => {
        throw new Error('Primary unavailable');
      },
      otherFolders: () => {
        throw new Error('Fallback unavailable');
      },
    });
    const waiting = throwing.tool.quitWaits();
    throwing.handlers.onVideoDone('mp4');
    await waiting;
    assert.strictEqual(throwing.files.size, 0);
  });

  test('waits for every in-flight recording save when a second recording starts before the first finishes saving', async () => {
    const firstSave = Promise.withResolvers<void>();
    const secondSave = Promise.withResolvers<void>();
    let saves = 0;
    const savedFiles: string[] = [];
    const given: { handlers?: OverlayHandlers } = {};
    const tool = new CaptureTool({
      settings: () => ({ enabled: true, shortcut: 'Ctrl+Í' }),
      hotkey: undefined,
      openOverlay: (handlers) => {
        given.handlers = handlers;
        return Promise.resolve({
          overlay: {
            startRecording: () => undefined,
            requestStop: () => undefined,
            close: () => undefined,
          },
          captureImage: () => Promise.resolve(new Uint8Array()),
        });
      },
      saveFolder: () => path.resolve('/gone'),
      ensureFolder: () => Promise.resolve(),
      exists: () => Promise.resolve(false),
      saveFile: async (file) => {
        saves += 1;
        if (saves === 1) {
          await firstSave.promise;
        } else {
          await secondSave.promise;
        }
        savedFiles.push(file);
      },
      focusApp: () => Promise.resolve(),
      openInPaint: () => Promise.resolve(),
      log: { info: () => undefined, warn: () => undefined },
      now: () => new Date(2026, 0, 12, 19, 57, 52),
    });
    tool.attach({ notice: () => undefined, openView: () => Promise.resolve() });

    await tool.trigger();
    given.handlers?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    given.handlers?.onVideoChunk(new Uint8Array([1, 2]));
    given.handlers?.onVideoDone('mp4');
    await settled();

    await tool.trigger();
    given.handlers?.onStartVideo({ left: 0, top: 0, width: 10, height: 10 });
    given.handlers?.onVideoChunk(new Uint8Array([3, 4]));
    given.handlers?.onVideoDone('mp4');
    await settled();

    secondSave.resolve();
    let done = false;
    const waiting = tool.quitWaits().then(() => {
      done = true;
    });
    await settled();
    assert.strictEqual(done, false);

    firstSave.resolve();
    await waiting;
    assert.strictEqual(done, true);
    assert.strictEqual(savedFiles.length, 2);
  });

  test('flushes an active recording via requestStop before destroying overlays when all windows close, and passes duringReload on reload shortcut failures', async () => {
    const recorded = await recordingOf();
    let destroyed = 0;
    recorded.tool.endOverlays(() => {
      destroyed += 1;
    });
    assert.strictEqual(recorded.given.stops, 1);
    assert.strictEqual(destroyed, 0);
    recorded.handlers.onVideoChunk(new Uint8Array([4, 5]));
    recorded.handlers.onVideoDone('mp4');
    await settled();
    assert.strictEqual(destroyed, 1);
    assert.deepStrictEqual(
      recorded.files.get(at('/gone')),
      new Uint8Array([1, 2, 3, 4, 5]),
    );

    const pendingSave = Promise.withResolvers<void>();
    const savingOnClose = await recordingOf({
      saveFile: async (file, bytes) => {
        await pendingSave.promise;
        savingOnClose.files.set(file, new Uint8Array(bytes));
      },
    });
    savingOnClose.handlers.onVideoDone('mp4');
    let destroyedAfterSave = 0;
    savingOnClose.tool.endOverlays(() => {
      destroyedAfterSave += 1;
    });
    assert.strictEqual(destroyedAfterSave, 1);
    pendingSave.resolve();
    await settled();
    assert.deepStrictEqual(savingOnClose.viewed, []);

    const h = createHarness();
    const reloadOptions: (boolean | undefined)[] = [];
    h.tool.attach({
      notice: (_notice, options) => {
        reloadOptions.push(options?.duringReload);
      },
      openView: () => Promise.resolve(),
    });
    h.tool.start();
    await settled();
    h.setHotkeyAccepts(false);
    h.setSettings({ enabled: true, shortcut: 'Ctrl+F12' });
    h.tool.reloadSettings(true);
    await settled();
    assert.deepStrictEqual(reloadOptions, [true]);
  });
});
