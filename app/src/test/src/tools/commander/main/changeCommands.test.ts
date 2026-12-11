import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { noSearch } from '../../../../../lib/shared/searchOptions';
import { plainOf } from '../../../../../lib/shared/sentences';
import {
  defaultRenameConfig,
  type RenamePreset,
} from '../../../../../tools/commander/shared/changeFiles';
import { localOffsetOfDateParts } from '../../../../../tools/commander/shared/dateParts';
import { keepAllFlags } from '../../../../../tools/commander/shared/mediaTypes';
import { ChangeCommands } from '../../../../../tools/commander/main/changeCommands';
import { renameUnlessTaken } from '../../../../../tools/commander/main/renaming';
import type { MediaMetadataAccess } from '../../../../../tools/commander/main/mediaMetadata';
import { newPane, Sides } from '../../../../../tools/commander/main/sides';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { CommanderPage } from './fakePage';
import { fakeShell } from './fakeShell';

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

suite('ChangeCommands', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('change-commands');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('opens Change Files, loads media metadata, renames, records recent, undoes, and writes dates and attributes', async () => {
    const a = path.join(folder, 'IMG_1.jpg');
    const b = path.join(folder, 'clip.mp4');
    fs.writeFileSync(a, 'photo');
    fs.writeFileSync(b, 'video');

    const writtenDates: {
      readonly file: string;
      readonly year: number;
      readonly fallbackOffset: number;
    }[] = [];
    const mediaMetadata: MediaMetadataAccess = {
      read: (files) => {
        const map = new Map();
        for (const file of files) {
          map.set(file, {
            writeKind: file.endsWith('.mp4') ? 'video' : 'image',
            date: {
              year: 2026,
              month: 10,
              day: 23,
              hour: 7,
              minute: 2,
              second: 45,
            },
          });
        }
        return Promise.resolve(map);
      },
      writeDate: (file, date, fallbackOffset) => {
        writtenDates.push({ file, year: date.year, fallbackOffset });
        return Promise.resolve();
      },
    };

    const sides = new Sides();
    const page = new CommanderPage();
    const { shell, notices, settled } = fakeShell(page);
    const left = newPane(folder);
    const right = newPane(folder);
    left.entries = [
      {
        name: 'IMG_1.jpg',
        folder: false,
        link: false,
        hidden: false,
        size: 5,
        modified: 1000,
      },
      {
        name: 'clip.mp4',
        folder: false,
        link: false,
        hidden: false,
        size: 5,
        modified: 1000,
      },
    ];
    sides.panes.set('t1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: 't1', watching: new Map() });

    const store = fakeStore();
    const commands = new ChangeCommands(
      {
        platform: process.platform,
        store,
        mediaMetadata,
      },
      sides,
      {
        shell: () => shell,
        list: () => Promise.resolve(),
        renameSearched: () => undefined,
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['IMG_1.jpg', 'clip.mp4'],
      initialTab: 'rename',
    });
    await settled();

    assert.ok(page.of('changeFilesOpened').length > 0);
    assert.ok(page.of('changeFilesMedia').length > 0);

    await commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [
        { from: 'IMG_1.jpg', to: '2026-10-23--07-02-45.jpg' },
        { from: 'clip.mp4', to: '2026-10-23--07-02-45.mp4' },
      ],
      config: {
        ...defaultRenameConfig,
        template: '[media.date]--[media.time][.ext]',
      },
    });
    assert.ok(fs.existsSync(path.join(folder, '2026-10-23--07-02-45.jpg')));
    assert.ok(fs.existsSync(path.join(folder, '2026-10-23--07-02-45.mp4')));

    await commands.undoRename(page, 't1');
    assert.ok(fs.existsSync(a));
    assert.ok(fs.existsSync(b));

    await commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['IMG_1.jpg', 'clip.mp4'],
      targets: { media: true, modified: true, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2025,
          month: 5,
          day: 1,
          hour: 12,
          minute: 0,
          second: 0,
        },
        stepSeconds: 1,
      },
      offsetMinutes: 60,
    });
    assert.strictEqual(writtenDates.length, 2);
    assert.strictEqual(writtenDates[0].year, 2025);
    assert.strictEqual(writtenDates[0].fallbackOffset, 60);

    writtenDates.length = 0;
    await commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['IMG_1.jpg'],
      targets: { media: true, modified: false, created: false },
      action: { kind: 'shift', days: 0, hours: 1, minutes: 0, seconds: 0 },
      offsetMinutes: 540,
    });
    assert.strictEqual(writtenDates.length, 1);
    assert.strictEqual(
      writtenDates[0].fallbackOffset,
      localOffsetOfDateParts({
        year: 2026,
        month: 10,
        day: 23,
        hour: 8,
        minute: 2,
        second: 45,
      }),
    );

    await commands.applyAttributes(page, {
      type: 'applyChangeAttributes',
      tab: 't1',
      relatives: ['IMG_1.jpg'],
      changes: { ...keepAllFlags, readOnly: 'set' },
    });
    await commands.applyAttributes(page, {
      type: 'applyChangeAttributes',
      tab: 't1',
      relatives: ['IMG_1.jpg'],
      changes: { ...keepAllFlags, readOnly: 'clear' },
    });

    assert.ok(notices.length >= 3);
    commands.close(page, 't1');
    assert.ok(page.of('changeFilesClosed').length > 0);

    const preset: RenamePreset = {
      name: 'Media by date',
      ...defaultRenameConfig,
      template: '[media.date]--[media.time][.ext]',
    };
    assert.strictEqual(preset.name, 'Media by date');
  });

  test('enforces ownership, archive and administrator refusals, path containment, collision checks, abort, concurrency, searched renames, and tab reload or move', async () => {
    const sub = path.join(folder, 'sub');
    fs.mkdirSync(sub);
    const a = path.join(folder, 'a.txt');
    const b = path.join(folder, 'b.txt');
    const nested = path.join(sub, 'nested.txt');
    fs.writeFileSync(a, 'alpha');
    fs.writeFileSync(b, 'beta');
    fs.writeFileSync(nested, 'deep');

    let releaseWrite: (() => void) | undefined;
    let firstWriteStarted: (() => void) | undefined;
    const writeStarted = new Promise<void>((resolve) => {
      firstWriteStarted = resolve;
    });
    const mediaMetadata: MediaMetadataAccess = {
      read: (files) =>
        Promise.resolve(
          new Map(files.map((file) => [file, { writeKind: 'image' as const }])),
        ),
      writeDate: (_file, _date, _offset, signal) =>
        new Promise<void>((resolve, reject) => {
          firstWriteStarted?.();
          firstWriteStarted = undefined;
          const onAbort = () => {
            const error = new Error('aborted');
            error.name = 'AbortError';
            reject(error);
          };
          if (signal?.aborted) {
            onAbort();
            return;
          }
          signal?.addEventListener('abort', onAbort, { once: true });
          releaseWrite = () => {
            signal?.removeEventListener('abort', onAbort);
            resolve();
          };
        }),
    };

    const sides = new Sides();
    const page = new CommanderPage();
    const foreignPage = new CommanderPage();
    const movedPage = new CommanderPage();
    const { shell, notices, settled } = fakeShell(page);
    const left = newPane(folder);
    const right = newPane(folder);
    const nestedRel = path.join('sub', 'nested.txt');
    const aEntry = {
      name: 'a.txt',
      folder: false,
      link: false,
      hidden: false,
      size: 5,
      modified: 1000,
    };
    const bEntry = {
      name: 'b.txt',
      folder: false,
      link: false,
      hidden: false,
      size: 4,
      modified: 1000,
    };
    const nestedEntry = {
      name: 'nested.txt',
      folder: false,
      link: false,
      hidden: false,
      size: 4,
      modified: 1000,
    };
    left.entries = [aEntry, bEntry];
    left.search = {
      walk: 1,
      query: {
        names: noSearch,
        kind: 'all',
        subfolders: true,
        includeHidden: false,
        includeOnline: false,
      },
      items: new Map([
        [nestedRel, nestedEntry],
        ['a.txt', aEntry],
        ['b.txt', bEntry],
      ]),
      byFolder: new Map([
        ['', [aEntry, bEntry]],
        [`sub${path.sep}`, [nestedEntry]],
      ]),
      dirty: new Set(),
      controller: new AbortController(),
      progress: {
        reading: false,
        stopped: false,
        folders: 1,
        failed: 0,
        matched: 3,
        skippedOnline: 0,
      },
      told: undefined,
      flushing: undefined,
      flushed: 0,
    };
    sides.panes.set('t1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: 't1', watching: new Map() });
    sides.shown.set(foreignPage, { tab: 't2', watching: new Map() });

    const searchedCalls: {
      readonly tab: string;
      readonly side: string;
      readonly pairs: readonly { readonly from: string; readonly to: string }[];
    }[] = [];
    const commands = new ChangeCommands(
      {
        platform: process.platform,
        store: fakeStore(),
        mediaMetadata,
      },
      sides,
      {
        shell: () => shell,
        list: () => Promise.resolve(),
        renameSearched: (tab, side, _pane, pairs) => {
          searchedCalls.push({ tab, side, pairs });
        },
      },
    );

    left.archive = path.join(folder, 'pack.zip');
    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['a.txt'],
      initialTab: 'rename',
    });
    assert.strictEqual(page.of('changeFilesOpened').length, 0);
    assert.strictEqual(notices.at(-1)?.level, 'error');
    left.archive = undefined;

    left.elevated = true;
    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['a.txt'],
      initialTab: 'rename',
    });
    assert.strictEqual(page.of('changeFilesOpened').length, 0);
    assert.strictEqual(notices.at(-1)?.level, 'error');
    left.elevated = undefined;

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['a.txt', 'b.txt', nestedRel, '../escape.txt'],
      initialTab: 'rename',
    });
    await settled();
    assert.strictEqual(page.of('changeFilesOpened').length, 1);
    assert.strictEqual(page.of('changeFilesOpened')[0].items.length, 3);

    await commands.applyRename(foreignPage, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [{ from: 'a.txt', to: 'hacked.txt' }],
      config: defaultRenameConfig,
    });
    assert.ok(fs.existsSync(a));

    await commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [
        { from: 'a.txt', to: 'same.txt' },
        { from: 'b.txt', to: 'same.txt' },
      ],
      config: defaultRenameConfig,
    });
    assert.ok(fs.existsSync(a));
    assert.ok(fs.existsSync(b));

    await commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [
        { from: 'a.txt', to: 'b.txt' },
        { from: 'b.txt', to: 'a.txt' },
        { from: nestedRel, to: path.join('sub', 'moved.txt') },
      ],
      config: defaultRenameConfig,
    });
    assert.strictEqual(fs.readFileSync(a, 'utf8'), 'beta');
    assert.strictEqual(fs.readFileSync(b, 'utf8'), 'alpha');
    assert.ok(fs.existsSync(path.join(sub, 'moved.txt')));
    assert.strictEqual(searchedCalls.length, 1);
    assert.strictEqual(searchedCalls[0].pairs.length, 3);

    sides.shown.delete(page);
    sides.shown.set(movedPage, { tab: 't1', watching: new Map() });
    commands.show(movedPage, 't1');
    assert.strictEqual(movedPage.of('changeFilesOpened').length, 1);
    assert.strictEqual(movedPage.of('changeFilesOpened')[0].canUndo, true);
    assert.strictEqual(movedPage.of('changeFilesOpened')[0].restore, true);
    assert.strictEqual(page.of('changeFilesOpened')[0].restore, undefined);
    commands.resend(movedPage);
    assert.strictEqual(movedPage.of('changeFilesOpened').length, 2);

    const jpg = path.join(folder, 'shot.jpg');
    fs.writeFileSync(jpg, 'pic');
    left.search = undefined;
    left.entries = [
      {
        name: 'shot.jpg',
        folder: false,
        link: false,
        hidden: false,
        size: 3,
        modified: 1000,
      },
    ];
    await commands.open(movedPage, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['shot.jpg'],
      initialTab: 'dates',
    });
    await settled();

    const dateWork = commands.applyDates(movedPage, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['shot.jpg'],
      targets: { media: true, modified: false, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2026,
          month: 5,
          day: 1,
          hour: 10,
          minute: 0,
          second: 0,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });
    await writeStarted;
    assert.strictEqual(commands.busy(), true);

    await commands.applyRename(movedPage, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [{ from: 'shot.jpg', to: 'blocked.jpg' }],
      config: defaultRenameConfig,
    });
    assert.ok(fs.existsSync(jpg));

    commands.stop(foreignPage, 't1');
    assert.strictEqual(commands.busy(), true);
    commands.stop(movedPage, 't1');
    await dateWork;
    assert.strictEqual(commands.busy(), false);

    releaseWrite?.();
    commands.quit();
    await commands.quitEnded();
    assert.strictEqual(commands.busy(), false);
  });

  test('keeps session locked during post-write refreshInspectedItems so concurrent rename cannot race or get overwritten', async () => {
    const jpg = path.join(folder, 'shot.jpg');
    fs.writeFileSync(jpg, 'pic');

    let readCalls = 0;
    let refreshReadStarted: (() => void) | undefined;
    const refreshStarted = new Promise<void>((resolve) => {
      refreshReadStarted = resolve;
    });
    let releaseRefreshRead: (() => void) | undefined;

    const mediaMetadata: MediaMetadataAccess = {
      read: (files) => {
        readCalls++;
        if (readCalls === 1) {
          return Promise.resolve(
            new Map(
              files.map((file) => [file, { writeKind: 'image' as const }]),
            ),
          );
        }
        return new Promise((resolve) => {
          refreshReadStarted?.();
          releaseRefreshRead = () =>
            resolve(
              new Map(
                files.map((file) => [
                  file,
                  {
                    writeKind: 'image' as const,
                    date: {
                      year: 2026,
                      month: 5,
                      day: 1,
                      hour: 10,
                      minute: 0,
                      second: 0,
                    },
                  },
                ]),
              ),
            );
        });
      },
      writeDate: () => Promise.resolve(),
    };

    const sides = new Sides();
    const page = new CommanderPage();
    const { shell, settled } = fakeShell(page);
    const left = newPane(folder);
    const right = newPane(folder);
    left.entries = [
      {
        name: 'shot.jpg',
        folder: false,
        link: false,
        hidden: false,
        size: 3,
        modified: 1000,
      },
    ];
    sides.panes.set('t1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: 't1', watching: new Map() });

    const commands = new ChangeCommands(
      {
        platform: process.platform,
        store: fakeStore(),
        mediaMetadata,
      },
      sides,
      {
        shell: () => shell,
        list: () => Promise.resolve(),
        renameSearched: () => undefined,
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['shot.jpg'],
      initialTab: 'dates',
    });
    await settled();

    const dateWork = commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['shot.jpg'],
      targets: { media: true, modified: false, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2026,
          month: 5,
          day: 1,
          hour: 10,
          minute: 0,
          second: 0,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });

    await refreshStarted;
    assert.strictEqual(commands.busy(), true);
    assert.strictEqual(
      page.of('changeFilesProgress').at(-1)?.progress?.kind,
      'dates',
    );

    await commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [{ from: 'shot.jpg', to: 'raced.jpg' }],
      config: defaultRenameConfig,
    });
    assert.ok(fs.existsSync(jpg));
    assert.strictEqual(fs.existsSync(path.join(folder, 'raced.jpg')), false);

    releaseRefreshRead?.();
    await dateWork;
    assert.strictEqual(commands.busy(), false);
    assert.strictEqual(
      page.of('changeFilesProgress').at(-1)?.progress,
      undefined,
    );
    assert.strictEqual(
      page.of('changeFilesUpdated').at(-1)?.items[0]?.media?.date?.year,
      2026,
    );
  });

  test('remaps session items, refreshes panes, preserves undoStack, and surfaces stranded recovery paths on blocked applyRename and undoRename', async () => {
    const a = path.join(folder, 'a.txt');
    const b = path.join(folder, 'b.txt');
    fs.writeFileSync(a, 'alpha');
    fs.writeFileSync(b, 'beta');

    let blockTarget: string | undefined = 'b.txt';
    const listed: (string | undefined)[] = [];
    const sides = new Sides();
    const page = new CommanderPage();
    const { shell, notices, settled } = fakeShell(page);
    const left = newPane(folder);
    const right = newPane(folder);
    left.entries = [
      {
        name: 'a.txt',
        folder: false,
        link: false,
        hidden: false,
        size: 5,
        modified: 1000,
      },
      {
        name: 'b.txt',
        folder: false,
        link: false,
        hidden: false,
        size: 4,
        modified: 1000,
      },
    ];
    sides.panes.set('t1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: 't1', watching: new Map() });

    const commands = new ChangeCommands(
      {
        platform: process.platform,
        store: fakeStore(),
        renameItem: async (from, to) => {
          if (blockTarget !== undefined && path.basename(to) === blockTarget) {
            throw new Error(`EACCES: ${blockTarget} locked`);
          }
          await renameUnlessTaken(from, to, process.platform);
        },
      },
      sides,
      {
        shell: () => shell,
        list: (_page, _tab, _side, _folder, _kind, _focus, select) => {
          listed.push(select);
          return Promise.resolve();
        },
        renameSearched: () => undefined,
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['a.txt', 'b.txt'],
      initialTab: 'rename',
    });
    await settled();

    await commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [
        { from: 'a.txt', to: 'b.txt' },
        { from: 'b.txt', to: 'a.txt' },
      ],
      config: defaultRenameConfig,
    });
    const afterApply = page.of('changeFilesUpdated').at(-1);
    assert.ok(afterApply !== undefined);
    assert.strictEqual(afterApply.canUndo, false);
    const recoveredApply = afterApply.renamed?.find(
      (pair) => pair.from === 'b.txt',
    )?.to;
    assert.ok(recoveredApply !== undefined);
    assert.ok(
      afterApply.items.some((item) => item.relative === recoveredApply),
    );
    assert.ok(listed.includes(recoveredApply));
    assert.ok(plainOf(notices.at(-1)?.message ?? '').includes(recoveredApply));

    blockTarget = undefined;
    await commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [
        { from: 'a.txt', to: recoveredApply },
        { from: recoveredApply, to: 'a.txt' },
      ],
      config: defaultRenameConfig,
    });
    assert.strictEqual(page.of('changeFilesUpdated').at(-1)?.canUndo, true);

    blockTarget = recoveredApply;
    await commands.undoRename(page, 't1');
    const afterUndo = page.of('changeFilesUpdated').at(-1);
    assert.ok(afterUndo !== undefined);
    assert.strictEqual(afterUndo.canUndo, true);
    const recoveredUndo = afterUndo.renamed?.find(
      (pair) => pair.from === recoveredApply,
    )?.to;
    assert.ok(recoveredUndo !== undefined);
    assert.ok(plainOf(notices.at(-1)?.message ?? '').includes(recoveredUndo));

    blockTarget = undefined;
    await commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [
        { from: 'a.txt', to: 'one.txt' },
        { from: recoveredUndo, to: 'two.txt' },
      ],
      config: defaultRenameConfig,
    });
    blockTarget = recoveredUndo;
    await commands.undoRename(page, 't1');
    assert.strictEqual(fs.existsSync(path.join(folder, 'a.txt')), true);
    assert.strictEqual(fs.existsSync(path.join(folder, 'two.txt')), true);
    assert.strictEqual(page.of('changeFilesUpdated').at(-1)?.canUndo, true);
    blockTarget = undefined;
    await commands.undoRename(page, 't1');
    assert.strictEqual(fs.existsSync(path.join(folder, recoveredUndo)), true);
  });
});
