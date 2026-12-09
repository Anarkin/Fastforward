import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { PassThrough } from 'node:stream';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { ChangeCommands } from '../../../../../tools/commander/main/changeCommands';
import { exifToolAt } from '../../../../../tools/commander/main/exifTool';
import { exifToolMetadata } from '../../../../../tools/commander/main/exifToolMetadata';
import type { MediaMetadataAccess } from '../../../../../tools/commander/main/mediaMetadata';
import { newPane, Sides } from '../../../../../tools/commander/main/sides';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { CommanderPage } from './fakePage';
import { fakeShell } from './fakeShell';

class FakeExifChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid = 4321;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  readonly written: string[] = [];

  constructor(private readonly onWrite?: (chunk: string) => void) {
    super();
    this.stdin.setEncoding('utf8');
    this.stdin.on('data', (chunk: string) => {
      this.written.push(chunk);
      this.onWrite?.(chunk);
    });
  }

  kill(): boolean {
    this.finish(null, 'SIGTERM');
    return true;
  }

  finish(code: number | null = 0, signal: NodeJS.Signals | null = null): void {
    if (this.exitCode !== null || this.signalCode !== null) {
      return;
    }
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
    this.emit('close', code, signal);
  }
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

function openSession(
  folder: string,
  fileName: string,
  mediaMetadata: MediaMetadataAccess,
) {
  const sides = new Sides();
  const page = new CommanderPage();
  const { shell, notices, settled } = fakeShell(page);
  const left = newPane(folder);
  const right = newPane(folder);
  left.entries = [
    {
      name: fileName,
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
  return { commands, page, notices, settled };
}

suite('ChangeCommands dates and shutdown lifecycle', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('change-dates');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('refreshes session items on partial date write failure and makes quit idempotent', async () => {
    const jpg = path.join(folder, 'partial.jpg');
    fs.writeFileSync(jpg, 'photo');

    let writeCount = 0;
    let disposeCalls = 0;
    const mediaMetadata: MediaMetadataAccess = {
      read: (files) =>
        Promise.resolve(
          new Map(
            files.map((file) => [
              file,
              {
                writeKind: 'image' as const,
                date: {
                  year: writeCount > 0 ? 2027 : 2025,
                  month: 1,
                  day: 2,
                  hour: 3,
                  minute: 4,
                  second: 5,
                },
              },
            ]),
          ),
        ),
      writeDate: (file) => {
        writeCount += 1;
        fs.unlinkSync(file);
        return Promise.resolve();
      },
      dispose: () => {
        disposeCalls += 1;
        return Promise.resolve();
      },
    };

    const { commands, page, notices, settled } = openSession(
      folder,
      'partial.jpg',
      mediaMetadata,
    );

    await commands.open(page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['partial.jpg'],
      initialTab: 'dates',
    });
    await settled();

    await commands.applyDates(page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['partial.jpg'],
      targets: { media: true, modified: true, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2027,
          month: 1,
          day: 2,
          hour: 3,
          minute: 4,
          second: 5,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });
    assert.strictEqual(notices.at(-1)?.level, 'error');
    assert.strictEqual(
      page.of('changeFilesUpdated').at(-1)?.items[0]?.media?.date?.year,
      2027,
    );

    commands.quit();
    commands.quit();
    await commands.quitEnded();
    assert.strictEqual(disposeCalls, 1);
  });

  test('quit lets an in-flight ExifTool write finish cleanly and times out a hung write without deadlocking', async () => {
    const jpg = path.join(folder, 'active.jpg');
    fs.writeFileSync(jpg, 'photo');

    let writeSeen: (() => void) | undefined;
    const writeStarted = new Promise<void>((resolve) => {
      writeSeen = resolve;
    });
    let gracefulStopped = 0;
    const healthyChild = new FakeExifChild((chunk) => {
      if (chunk.includes('-execute1')) {
        healthyChild.stdout.write('[]\r\n{ready1}\r\n');
        healthyChild.stderr.write('{ready1}\r\n');
      } else if (chunk.includes('-execute2')) {
        writeSeen?.();
      } else if (chunk.includes('-stay_open\nFalse\n')) {
        healthyChild.finish(0);
      }
    });
    const healthyClient = exifToolAt('exiftool', {
      platform: 'win32',
      disposeGraceMilliseconds: 500,
      stopGraceMilliseconds: 100,
      spawnProcess: () => healthyChild,
      stopProcessTree: () => {
        gracefulStopped += 1;
        healthyChild.finish(1);
        return Promise.resolve();
      },
    });
    const healthy = openSession(
      folder,
      'active.jpg',
      exifToolMetadata(healthyClient),
    );
    await healthy.commands.open(healthy.page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['active.jpg'],
      initialTab: 'dates',
    });
    await healthy.settled();

    const applying = healthy.commands.applyDates(healthy.page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['active.jpg'],
      targets: { media: true, modified: false, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2028,
          month: 1,
          day: 2,
          hour: 3,
          minute: 4,
          second: 5,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });
    await writeStarted;
    healthy.commands.quit();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(
      healthyChild.written.join('').includes('-stay_open\nFalse\n'),
      false,
    );
    assert.strictEqual(gracefulStopped, 0);

    healthyChild.stdout.write('    1 image files updated\r\n{ready2}\r\n');
    healthyChild.stderr.write('{ready2}\r\n');
    await Promise.all([applying, healthy.commands.quitEnded()]);
    assert.strictEqual(gracefulStopped, 0);
    assert.strictEqual(
      healthyChild.written.join('').includes('-stay_open\nFalse\n'),
      true,
    );

    let hungSeen: (() => void) | undefined;
    const hungStarted = new Promise<void>((resolve) => {
      hungSeen = resolve;
    });
    let hungStopped = 0;
    const hungChild = new FakeExifChild((chunk) => {
      if (chunk.includes('-execute1')) {
        hungChild.stdout.write('[]\r\n{ready1}\r\n');
        hungChild.stderr.write('{ready1}\r\n');
      } else if (chunk.includes('-execute2')) {
        hungSeen?.();
      }
    });
    const hungClient = exifToolAt('exiftool', {
      platform: 'win32',
      disposeGraceMilliseconds: 40,
      stopGraceMilliseconds: 40,
      spawnProcess: () => hungChild,
      stopProcessTree: () => {
        hungStopped += 1;
        hungChild.finish(1);
        return Promise.resolve();
      },
    });
    const hung = openSession(
      folder,
      'active.jpg',
      exifToolMetadata(hungClient),
    );
    await hung.commands.open(hung.page, {
      type: 'openChangeFiles',
      tab: 't1',
      side: 'left',
      folder,
      names: ['active.jpg'],
      initialTab: 'dates',
    });
    await hung.settled();

    const hungApply = hung.commands.applyDates(hung.page, {
      type: 'applyChangeDates',
      tab: 't1',
      relatives: ['active.jpg'],
      targets: { media: true, modified: false, created: false },
      action: {
        kind: 'set',
        date: {
          year: 2029,
          month: 1,
          day: 2,
          hour: 3,
          minute: 4,
          second: 5,
        },
        stepSeconds: 0,
      },
      offsetMinutes: 0,
    });
    await hungStarted;
    hung.commands.quit();
    await Promise.all([hungApply, hung.commands.quitEnded()]);
    assert.strictEqual(hungStopped, 1);
  });
});
