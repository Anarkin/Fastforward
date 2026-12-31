import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, suite, test } from 'vitest';
import { ChangeCommands } from '../../../../../tools/commander/main/changeCommands';
import { newPane, Sides } from '../../../../../tools/commander/main/sides';
import { defaultRenameConfig } from '../../../../../tools/commander/shared/changeFiles';
import { FakeStore } from '../../../../helpers/fakeStore';
import { CommanderPage } from './fakePage';
import { fakeShell } from './fakeShell';

const tempFolders: string[] = [];

function makeTempDir(): string {
  const dir = fs.mkdtempSync(path.join(os.tmpdir(), 'ff-change-races-'));
  tempFolders.push(dir);
  return dir;
}

afterEach(() => {
  while (tempFolders.length > 0) {
    const dir = tempFolders.pop();
    if (dir !== undefined) {
      fs.rmSync(dir, { recursive: true, force: true });
    }
  }
});

suite('Commander ChangeCommands rename close and reopen races', () => {
  test('still refreshes panes and posts failure notice when Change Files closes mid-rename', async () => {
    const folder = makeTempDir();
    fs.writeFileSync(path.join(folder, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(folder, 'b.txt'), 'beta');

    const gate = Promise.withResolvers<void>();
    const sides = new Sides();
    const page = new CommanderPage();
    const { shell, notices } = fakeShell(page);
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

    const entered = Promise.withResolvers<void>();
    const refreshed: string[] = [];
    const commands = new ChangeCommands(
      {
        platform: process.platform,
        store: new FakeStore(),
        renameItem: async (from, to) => {
          entered.resolve();
          await gate.promise;
          if (path.basename(from) === 'b.txt') {
            throw Object.assign(new Error('locked'), { code: 'EBUSY' });
          }
          await fs.promises.rename(from, to);
        },
      },
      sides,
      {
        shell: () => shell,
        list: (_page, _tab, side, listed) => {
          refreshed.push(`${side}:${listed}`);
          return Promise.resolve();
        },
        renameSearched: () => {},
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

    const renaming = commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [
        { from: 'a.txt', to: 'a-new.txt' },
        { from: 'b.txt', to: 'b-new.txt' },
      ],
      config: defaultRenameConfig,
    });
    await entered.promise;
    commands.close(page, 't1');
    gate.resolve();
    await renaming;

    assert.ok(refreshed.length > 0, 'expected panes to refresh after rename');
    assert.ok(
      notices.some((notice) => notice.level === 'error'),
      'expected error notice for failed rename even after closing Change Files',
    );
  });

  test('awaits prior in-flight tabWork before inspecting disk items on reopen', async () => {
    const folder = makeTempDir();
    fs.writeFileSync(path.join(folder, 'a.txt'), 'alpha');

    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const sides = new Sides();
    const page = new CommanderPage();
    const { shell } = fakeShell(page);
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
    ];
    sides.panes.set('t1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: 't1', watching: new Map() });

    const commands = new ChangeCommands(
      {
        platform: process.platform,
        store: new FakeStore(),
        renameItem: async (from, to) => {
          entered.resolve();
          await gate.promise;
          await fs.promises.rename(from, to);
        },
      },
      sides,
      {
        shell: () => shell,
        list: () => Promise.resolve(),
        renameSearched: () => {},
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['a.txt'],
      initialTab: 'rename',
    });

    const renaming = commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [{ from: 'a.txt', to: 'b.txt' }],
      config: defaultRenameConfig,
    });
    await entered.promise;

    left.entries = [
      {
        name: 'b.txt',
        folder: false,
        link: false,
        hidden: false,
        size: 5,
        modified: 1000,
      },
    ];
    const reopening = commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['b.txt'],
      initialTab: 'rename',
    });
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.strictEqual(page.of('changeFilesOpened').length, 1);

    gate.resolve();
    await Promise.all([renaming, reopening]);

    const opened = page.of('changeFilesOpened').at(-1);
    assert.ok(opened !== undefined);
    assert.deepStrictEqual(
      opened.items.map((item) => item.relative),
      ['b.txt'],
    );
    assert.strictEqual(opened.items[0]?.size, 5);
    assert.strictEqual(opened.existingRelatives?.includes('b.txt'), true);
  });

  test('aborts reopening Change Files when the pane navigates away while awaiting prior tabWork', async () => {
    const folder = makeTempDir();
    const other = makeTempDir();
    fs.writeFileSync(path.join(folder, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(other, 'b.txt'), 'other');

    const entered = Promise.withResolvers<void>();
    const gate = Promise.withResolvers<void>();
    const sides = new Sides();
    const page = new CommanderPage();
    const { shell } = fakeShell(page);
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
    ];
    sides.panes.set('t1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: 't1', watching: new Map() });

    const commands = new ChangeCommands(
      {
        platform: process.platform,
        store: new FakeStore(),
        renameItem: async (from, to) => {
          entered.resolve();
          await gate.promise;
          await fs.promises.rename(from, to);
        },
      },
      sides,
      {
        shell: () => shell,
        list: () => Promise.resolve(),
        renameSearched: () => {},
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['a.txt'],
      initialTab: 'rename',
    });

    const renaming = commands.applyRename(page, {
      type: 'applyChangeRename',
      tab: 't1',
      pairs: [{ from: 'a.txt', to: 'b.txt' }],
      config: defaultRenameConfig,
    });
    await entered.promise;

    left.entries = [
      {
        name: 'b.txt',
        folder: false,
        link: false,
        hidden: false,
        size: 5,
        modified: 1000,
      },
    ];
    const reopening = commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['b.txt'],
      initialTab: 'rename',
    });
    left.folder = other;

    gate.resolve();
    await Promise.all([renaming, reopening]);

    assert.strictEqual(page.of('changeFilesOpened').length, 1);
  });

  test('blocks media-dependent applyDates while loading, allows readonly-media shift, and applies after media finishes', async () => {
    const folder = makeTempDir();
    const photo = path.join(folder, 'shot.jpg');
    const clip = path.join(folder, 'clip.mkv');
    fs.writeFileSync(photo, Buffer.from([0xff, 0xd8, 0xff, 0xd9]));
    fs.writeFileSync(clip, Buffer.from([0x1a, 0x45, 0xdf, 0xa3]));
    const originalMtime = new Date(2026, 5, 1, 12, 0, 0);
    fs.utimesSync(photo, originalMtime, originalMtime);
    fs.utimesSync(clip, originalMtime, originalMtime);

    const mediaGate = Promise.withResolvers<void>();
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
        size: 4,
        modified: originalMtime.getTime(),
      },
      {
        name: 'clip.mkv',
        folder: false,
        link: false,
        hidden: false,
        size: 4,
        modified: originalMtime.getTime(),
      },
    ];
    sides.panes.set('t1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: 't1', watching: new Map() });

    let wroteMedia = 0;
    const commands = new ChangeCommands(
      {
        platform: process.platform,
        store: new FakeStore(),
        mediaMetadata: {
          read: async () => {
            await mediaGate.promise;
            return new Map([
              [
                photo,
                {
                  writeKind: 'image' as const,
                  date: {
                    year: 2026,
                    month: 6,
                    day: 1,
                    hour: 10,
                    minute: 0,
                    second: 0,
                  },
                },
              ],
            ]);
          },
          writeDate: () => {
            wroteMedia += 1;
            return Promise.resolve();
          },
          copyMetadata: () => Promise.resolve(),
        },
      },
      sides,
      {
        shell: () => shell,
        list: () => Promise.resolve(),
        renameSearched: () => {},
      },
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['shot.jpg', 'clip.mkv'],
      initialTab: 'dates',
    });

    await commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['shot.jpg'],
      targets: { media: true, modified: true, created: false },
      action: { kind: 'shift', days: 0, hours: 2, minutes: 0, seconds: 0 },
      offsetMinutes: 0,
    });
    await commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['shot.jpg'],
      targets: { media: false, modified: true, created: false },
      action: { kind: 'sync', source: 'media' },
      offsetMinutes: 0,
    });
    assert.strictEqual(
      Math.trunc(fs.statSync(photo).mtimeMs / 1000),
      Math.trunc(originalMtime.getTime() / 1000),
    );
    assert.strictEqual(wroteMedia, 0);

    await commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['clip.mkv'],
      targets: { media: true, modified: true, created: false },
      action: { kind: 'shift', days: 0, hours: 2, minutes: 0, seconds: 0 },
      offsetMinutes: 0,
    });
    assert.strictEqual(
      Math.trunc(fs.statSync(clip).mtimeMs / 1000),
      Math.trunc((originalMtime.getTime() + 2 * 3600 * 1000) / 1000),
    );

    mediaGate.resolve();
    await settled();
    await commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['shot.jpg'],
      targets: { media: true, modified: true, created: false },
      action: { kind: 'shift', days: 0, hours: 2, minutes: 0, seconds: 0 },
      offsetMinutes: 0,
    });
    assert.strictEqual(wroteMedia, 1);
    commands.closeTab('t1');
  });
});
