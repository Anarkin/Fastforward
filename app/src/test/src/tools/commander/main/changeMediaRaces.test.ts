import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { ChangeCommands } from '../../../../../tools/commander/main/changeCommands';
import type { MediaMetadataAccess } from '../../../../../tools/commander/main/mediaMetadata';
import { newPane, Sides } from '../../../../../tools/commander/main/sides';
import {
  defaultRenameConfig,
  type RenameConfig,
} from '../../../../../tools/commander/shared/changeFiles';
import type { MediaInfo } from '../../../../../tools/commander/shared/mediaTypes';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { CommanderPage } from './fakePage';
import { fakeShell } from './fakeShell';

function abortError(): Error {
  return Object.assign(new Error('Aborted'), { name: 'AbortError' });
}

function fakeStore() {
  const data = new Map<string, unknown>();
  return {
    get: (key: string) => data.get(key),
    update: (key: string, value: unknown) => {
      data.set(key, value);
      return Promise.resolve();
    },
  };
}

function mediaWithYear(year: number, camera?: string): MediaInfo {
  return {
    writeKind: 'image',
    date: {
      year,
      month: 6,
      day: 15,
      hour: 12,
      minute: 0,
      second: 0,
    },
    ...(camera !== undefined && { camera }),
  };
}

function openSession(
  folder: string,
  entries: readonly { readonly name: string; readonly folder?: boolean }[],
  mediaMetadata: MediaMetadataAccess,
  renameItem?: (from: string, to: string) => Promise<void>,
) {
  const sides = new Sides();
  const page = new CommanderPage();
  const { shell, notices, settled } = fakeShell(page);
  const left = newPane(folder);
  const right = newPane(folder);
  left.entries = entries.map((entry) => ({
    name: entry.name,
    folder: entry.folder ?? false,
    link: false,
    hidden: false,
    size: entry.folder === true ? 0 : 5,
    modified: 1000,
  }));
  sides.panes.set('t1', { left, right, active: 'left' });
  sides.shown.set(page, { tab: 't1', watching: new Map() });
  const commands = new ChangeCommands(
    {
      platform: process.platform,
      store: fakeStore(),
      mediaMetadata,
      ...(renameItem !== undefined && { renameItem }),
    },
    sides,
    {
      shell: () => shell,
      list: () => Promise.resolve(),
      renameSearched: () => undefined,
    },
  );
  return { commands, page, notices, settled };
}

function abortableWait(
  hold: Promise<void>,
  signal: AbortSignal | undefined,
): Promise<void> {
  if (signal?.aborted === true) {
    return Promise.reject(abortError());
  }
  return new Promise<void>((resolve, reject) => {
    const onAbort = () => reject(abortError());
    signal?.addEventListener('abort', onAbort, { once: true });
    void hold.then(() => {
      signal?.removeEventListener('abort', onAbort);
      resolve();
    });
  });
}

const baseRenameConfig: RenameConfig = {
  ...defaultRenameConfig,
  template: '[name][.ext]',
};

suite('ChangeCommands media load concurrency and abort handling', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('change-media-races');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('pauses and resumes initial media load across rename, undo, and show without letting stale completions or rejections corrupt state', async () => {
    const photo = path.join(folder, 'photo.jpg');
    fs.writeFileSync(photo, 'photo');

    const readCalls: {
      readonly files: readonly string[];
      readonly signal: AbortSignal | undefined;
    }[] = [];
    const staleResolveHold = Promise.withResolvers<void>();
    const renameGate = Promise.withResolvers<void>();
    const renameStarted = Promise.withResolvers<void>();
    const secondReadHold = Promise.withResolvers<void>();
    const thirdReadHold = Promise.withResolvers<void>();

    const { commands, page, settled } = openSession(
      folder,
      [{ name: 'photo.jpg' }],
      {
        read: async (files, signal) => {
          const call = readCalls.length;
          readCalls.push({ files: [...files], signal });
          if (call === 0) {
            await staleResolveHold.promise;
            return new Map(files.map((file) => [file, mediaWithYear(2020)]));
          }
          if (call === 1) {
            await abortableWait(secondReadHold.promise, signal);
            return new Map(files.map((file) => [file, mediaWithYear(2026)]));
          }
          await abortableWait(thirdReadHold.promise, signal);
          return new Map(files.map((file) => [file, mediaWithYear(2028)]));
        },
        writeDate: () => Promise.resolve(),
      },
      async (from, to) => {
        if (
          path.basename(from) === 'photo.jpg' &&
          path.basename(to) === 'moved.jpg'
        ) {
          renameStarted.resolve();
          await renameGate.promise;
        }
        await fs.promises.rename(from, to);
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['photo.jpg'],
      initialTab: 'rename',
    });
    assert.strictEqual(readCalls.length, 1);
    assert.strictEqual(readCalls[0]?.signal?.aborted, false);

    const renaming = commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [{ from: 'photo.jpg', to: 'moved.jpg' }],
      config: baseRenameConfig,
    });
    await renameStarted.promise;
    assert.strictEqual(readCalls[0]?.signal?.aborted, true);

    commands.show(page, 't1');
    assert.strictEqual(page.of('changeFilesOpened').at(-1)?.mediaLoading, true);

    renameGate.resolve();
    await renaming;

    assert.strictEqual(readCalls.length, 2);
    assert.deepStrictEqual(readCalls[1]?.files, [
      path.join(folder, 'moved.jpg'),
    ]);
    assert.strictEqual(readCalls[1]?.signal?.aborted, false);

    staleResolveHold.resolve();
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(page.of('changeFilesMedia').length, 0);

    await commands.undoRename(page, 't1');
    assert.strictEqual(readCalls[1]?.signal?.aborted, true);
    assert.strictEqual(readCalls.length, 3);
    assert.deepStrictEqual(readCalls[2]?.files, [photo]);
    await new Promise((resolve) => setImmediate(resolve));
    assert.strictEqual(page.of('changeFilesMedia').length, 0);

    await commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [{ from: 'photo.jpg', to: 'plain.txt' }],
      config: baseRenameConfig,
    });
    assert.strictEqual(readCalls[2]?.signal?.aborted, true);
    secondReadHold.resolve();
    thirdReadHold.resolve();
    await settled();

    assert.strictEqual(readCalls.length, 3);
    assert.strictEqual(page.of('changeFilesMedia').length, 1);
    assert.deepStrictEqual(page.of('changeFilesMedia').at(-1)?.media, {});

    commands.show(page, 't1');
    assert.strictEqual(
      page.of('changeFilesOpened').at(-1)?.mediaLoading,
      false,
    );
  });

  test('avoids redundant media reads on applyDates while keeping mediaLoading active for untouched files', async () => {
    const first = path.join(folder, 'first.jpg');
    const second = path.join(folder, 'second.jpg');
    fs.writeFileSync(first, '1');
    fs.writeFileSync(second, '2');

    const readCalls: {
      readonly files: readonly string[];
      readonly signal: AbortSignal | undefined;
    }[] = [];
    const initialHold = Promise.withResolvers<void>();
    const writeGate = Promise.withResolvers<void>();
    const writeStarted = Promise.withResolvers<void>();

    const { commands, page, settled } = openSession(
      folder,
      [{ name: 'first.jpg' }, { name: 'second.jpg' }],
      {
        read: async (files, signal) => {
          const call = readCalls.length;
          readCalls.push({ files: [...files], signal });
          if (call === 0) {
            await abortableWait(initialHold.promise, signal);
            return new Map(files.map((file) => [file, mediaWithYear(2020)]));
          }
          return new Map(
            files.map((file) => [
              file,
              mediaWithYear(file === first ? 2027 : 2024),
            ]),
          );
        },
        writeDate: async () => {
          writeStarted.resolve();
          await writeGate.promise;
        },
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['first.jpg', 'second.jpg'],
      initialTab: 'dates',
    });
    assert.strictEqual(readCalls.length, 1);

    const applying = commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['first.jpg'],
      targets: { media: true, modified: false, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2027,
          month: 6,
          day: 15,
          hour: 12,
          minute: 0,
          second: 0,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });
    await writeStarted.promise;
    assert.strictEqual(readCalls[0]?.signal?.aborted, true);

    commands.show(page, 't1');
    assert.strictEqual(page.of('changeFilesOpened').at(-1)?.mediaLoading, true);

    writeGate.resolve();
    await applying;
    initialHold.resolve();
    await settled();

    assert.strictEqual(readCalls.length, 3);
    assert.deepStrictEqual(readCalls[1]?.files, [first]);
    assert.deepStrictEqual(readCalls[2]?.files, [second]);
    assert.strictEqual(
      page.of('changeFilesUpdated').at(-1)?.items[0]?.media?.date?.year,
      2027,
    );
    assert.strictEqual(
      page.of('changeFilesMedia').at(-1)?.media['second.jpg']?.date?.year,
      2024,
    );

    const single = path.join(folder, 'only.jpg');
    fs.writeFileSync(single, 'only');
    const singleReads: string[][] = [];
    const singleHold = Promise.withResolvers<void>();
    const singleSession = openSession(folder, [{ name: 'only.jpg' }], {
      read: async (files, signal) => {
        const call = singleReads.length;
        singleReads.push([...files]);
        if (call === 0) {
          await abortableWait(singleHold.promise, signal);
        }
        return new Map(files.map((file) => [file, mediaWithYear(2029)]));
      },
      writeDate: () => Promise.resolve(),
    });
    await singleSession.commands.open(singleSession.page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['only.jpg'],
      initialTab: 'dates',
    });
    await singleSession.commands.applyDates(singleSession.page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['only.jpg'],
      targets: { media: true, modified: false, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2029,
          month: 6,
          day: 15,
          hour: 12,
          minute: 0,
          second: 0,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });
    singleHold.resolve();
    await singleSession.settled();

    assert.strictEqual(singleReads.length, 2);
    assert.deepStrictEqual(singleReads[1], [single]);
    assert.deepStrictEqual(
      singleSession.page.of('changeFilesMedia').at(-1)?.media,
      {},
    );
    assert.strictEqual(
      singleSession.page.of('changeFilesUpdated').at(-1)?.items[0]?.media?.date
        ?.year,
      2029,
    );
  });

  test('excludes media-named folders from refreshInspectedItems and preserves loaded media when stop aborts refresh', async () => {
    const mediaFolder = path.join(folder, 'album.jpg');
    const photo = path.join(folder, 'shot.jpg');
    fs.mkdirSync(mediaFolder);
    fs.writeFileSync(photo, 'photo');

    const readCalls: {
      readonly files: readonly string[];
      readonly signal: AbortSignal | undefined;
    }[] = [];
    const refreshHold = Promise.withResolvers<void>();
    const refreshStarted = Promise.withResolvers<void>();

    const { commands, page, settled } = openSession(
      folder,
      [{ name: 'album.jpg', folder: true }, { name: 'shot.jpg' }],
      {
        read: async (files, signal) => {
          const call = readCalls.length;
          readCalls.push({ files: [...files], signal });
          if (call === 1) {
            refreshStarted.resolve();
            await abortableWait(refreshHold.promise, signal);
          }
          return new Map(
            files.map((file) => [file, mediaWithYear(2025, 'Nikon Z8')]),
          );
        },
        writeDate: () => Promise.resolve(),
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['album.jpg', 'shot.jpg'],
      initialTab: 'dates',
    });
    await settled();
    assert.deepStrictEqual(readCalls[0]?.files, [photo]);

    const applying = commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['album.jpg', 'shot.jpg'],
      targets: { media: true, modified: true, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2027,
          month: 3,
          day: 4,
          hour: 5,
          minute: 6,
          second: 7,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });
    await refreshStarted.promise;
    assert.deepStrictEqual(readCalls[1]?.files, [photo]);
    assert.notStrictEqual(readCalls[1]?.signal, undefined);
    assert.strictEqual(readCalls[1]?.signal?.aborted, false);

    commands.stop(page, 't1');
    assert.strictEqual(readCalls[1]?.signal?.aborted, true);
    refreshHold.resolve();
    await applying;

    const updatedShot = page
      .of('changeFilesUpdated')
      .at(-1)
      ?.items.find((item) => item.relative === 'shot.jpg');
    assert.strictEqual(updatedShot?.media?.date?.year, 2025);
    assert.strictEqual(updatedShot?.media?.camera, 'Nikon Z8');
  });

  test('refreshes already-written files with a fresh abortable signal after mid-run stop while preserving metadata on second stop', async () => {
    const first = path.join(folder, 'one.jpg');
    const second = path.join(folder, 'two.jpg');
    fs.writeFileSync(first, '1');
    fs.writeFileSync(second, '2');

    const written: string[] = [];
    const readSignals: {
      readonly files: readonly string[];
      readonly signal: AbortSignal | undefined;
    }[] = [];
    const refreshStarted = Promise.withResolvers<void>();
    const refreshHold = Promise.withResolvers<void>();

    const { commands, page, settled } = openSession(
      folder,
      [{ name: 'one.jpg' }, { name: 'two.jpg' }],
      {
        read: async (files, signal) => {
          const call = readSignals.length;
          readSignals.push({ files: [...files], signal });
          if (call === 1) {
            refreshStarted.resolve();
            await abortableWait(refreshHold.promise, signal);
          }
          return new Map(
            files.map((file) => [file, mediaWithYear(2023, 'Canon R5')]),
          );
        },
        writeDate: (file) => {
          written.push(file);
          commands.stop(page, 't1');
          return Promise.resolve();
        },
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['one.jpg', 'two.jpg'],
      initialTab: 'dates',
    });
    await settled();

    const applying = commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['one.jpg', 'two.jpg'],
      targets: { media: true, modified: false, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2028,
          month: 4,
          day: 5,
          hour: 6,
          minute: 7,
          second: 8,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });
    await refreshStarted.promise;
    assert.deepStrictEqual(written, [first]);
    assert.deepStrictEqual(readSignals[1]?.files, [first]);
    assert.strictEqual(readSignals[1]?.signal?.aborted, false);

    commands.stop(page, 't1');
    assert.strictEqual(readSignals[1]?.signal?.aborted, true);
    refreshHold.resolve();
    await applying;

    const updatedOne = page
      .of('changeFilesUpdated')
      .at(-1)
      ?.items.find((item) => item.relative === 'one.jpg');
    assert.strictEqual(updatedOne?.media?.date?.year, 2023);
    assert.strictEqual(updatedOne?.media?.camera, 'Canon R5');
  });

  test('pauses and resumes in-flight initial media load across applyAttributes so metadata is never overwritten by a stale snapshot', async () => {
    const photo = path.join(folder, 'attr.jpg');
    fs.writeFileSync(photo, 'photo');

    const readCalls: {
      readonly files: readonly string[];
      readonly signal: AbortSignal | undefined;
    }[] = [];
    const initialHold = Promise.withResolvers<void>();

    const { commands, page, settled } = openSession(
      folder,
      [{ name: 'attr.jpg' }],
      {
        read: async (files, signal) => {
          const call = readCalls.length;
          readCalls.push({ files: [...files], signal });
          if (call === 0) {
            await initialHold.promise;
            return new Map(files.map((file) => [file, mediaWithYear(2020)]));
          }
          return new Map(
            files.map((file) => [file, mediaWithYear(2026, 'Sony A7')]),
          );
        },
        writeDate: () => Promise.resolve(),
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['attr.jpg'],
      initialTab: 'attributes',
    });
    assert.strictEqual(readCalls.length, 1);

    const applying = commands.applyAttributes(page, {
      type: 'applyChangeAttributes',
      tab: 't1',
      relatives: ['attr.jpg'],
      changes: {
        readOnly: 'keep',
        hidden: 'keep',
        system: 'keep',
        archive: 'keep',
        executable: 'keep',
      },
    });
    assert.strictEqual(readCalls[0]?.signal?.aborted, true);

    commands.show(page, 't1');
    assert.strictEqual(page.of('changeFilesOpened').at(-1)?.mediaLoading, true);

    initialHold.resolve();
    await applying;
    await settled();

    assert.strictEqual(readCalls.length, 2);
    assert.strictEqual(
      page.of('changeFilesMedia').at(-1)?.media['attr.jpg']?.date?.year,
      2026,
    );
    assert.strictEqual(
      page.of('changeFilesMedia').at(-1)?.media['attr.jpg']?.camera,
      'Sony A7',
    );
    commands.show(page, 't1');
    assert.strictEqual(
      page.of('changeFilesOpened').at(-1)?.mediaLoading,
      false,
    );
    assert.strictEqual(
      page.of('changeFilesOpened').at(-1)?.items[0]?.media?.camera,
      'Sony A7',
    );
  });
});
