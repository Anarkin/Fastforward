import { brand } from '../../../lib/shared/brand';
import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { suite, test } from 'vitest';
import type { Notice } from '../../../shell/main/toolContract';
import type { ToWebview, UpdateStatus } from '../../../shell/shared/protocol';
import { plainOf } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import {
  autoUpdaterFrom,
  installOrAsk,
  Updates,
  type UpdateCheck,
  type Updater,
} from '../../../boot/updates';
import type { UpdateMode } from '../../../boot/installation';
import { fakeTimer } from '../../helpers/fakeTimer';
import { recordingLog } from '../../helpers/stub';

class FakeUpdater extends EventEmitter implements Updater {
  autoDownload = true;
  readonly checks: PromiseWithResolvers<UpdateCheck | null>[] = [];
  readonly installs: [boolean, boolean][] = [];

  checkForUpdates(): Promise<UpdateCheck | null> {
    const check = Promise.withResolvers<UpdateCheck | null>();
    this.checks.push(check);
    return check.promise;
  }

  quitAndInstall(isSilent: boolean, isForceRunAfter: boolean): void {
    this.installs.push([isSilent, isForceRunAfter]);
  }
}

const settle = () => new Promise((resolve) => setImmediate(resolve));

const upToDate: UpdateCheck = {
  isUpdateAvailable: false,
  updateInfo: { version: '6.0.0' },
};

function found(downloaded: Promise<unknown> | null): UpdateCheck {
  return {
    isUpdateAvailable: true,
    updateInfo: { version: '7.0.0' },
    downloadPromise: downloaded,
  };
}

function withUpdates(
  mode: UpdateMode = 'install',
  writesEnded: () => Promise<unknown> = () => Promise.resolve(),
) {
  const updater = new FakeUpdater();
  const posted: ToWebview[] = [];
  const told: Notice[] = [];
  const opened: string[] = [];
  const { timer, waiting, fire } = fakeTimer();
  const { log, error } = recordingLog();
  const updates = new Updates(
    mode,
    '6.0.0',
    updater,
    (message) => posted.push(message),
    (notice) => told.push(notice),
    log,
    (url) => opened.push(url),
    writesEnded,
    timer,
  );
  return {
    updates,
    updater,
    opened,
    waiting,
    fire,
    logged: error,
    posted,
    notices: () =>
      told.map((notice) => `${notice.level}: ${plainOf(notice.message)}`),
    statuses: () =>
      posted.flatMap((message): UpdateStatus[] =>
        message.type === 'update' ? [message.status] : [],
      ),
  };
}

suite('Updates', () => {
  test('checks on start and again 4 hours after each check ends, quietly while nothing is new', async () => {
    const { updates, updater, waiting, fire, notices, statuses } =
      withUpdates();
    updates.start();
    assert.strictEqual(updater.checks.length, 1);
    assert.deepStrictEqual(updates.status, { kind: 'checking' });
    assert.strictEqual(waiting().length, 0);
    updater.checks[0].resolve(upToDate);
    await settle();
    assert.deepStrictEqual(updates.status, { kind: 'upToDate' });
    assert.deepStrictEqual(
      waiting().map((entry) => entry.ms),
      [4 * 3_600_000],
    );
    await fire();
    assert.strictEqual(updater.checks.length, 2);
    assert.deepStrictEqual(notices(), []);
    assert.deepStrictEqual(statuses(), [
      { kind: 'checking' },
      { kind: 'upToDate' },
      { kind: 'checking' },
    ]);
  });

  test('starts checking once the first load of the page ends, also when a reload cut it short, as the settings changing while the app starts reload the page', async () => {
    const loaded = withUpdates();
    const load = Promise.withResolvers<void>();
    loaded.updates.startAfter(load.promise);
    await settle();
    assert.strictEqual(loaded.updater.checks.length, 0);
    load.resolve();
    await settle();
    assert.strictEqual(loaded.updater.checks.length, 1);
    const aborted = withUpdates();
    aborted.updates.startAfter(
      Promise.reject(
        Object.assign(
          new Error("ERR_ABORTED (-3) loading 'app://app/index.html'"),
          { code: 'ERR_ABORTED', errno: -3 },
        ),
      ),
    );
    await settle();
    assert.strictEqual(aborted.updater.checks.length, 1);
  });

  test('downloads an update it finds, showing how far it got, then says it is ready and stops checking', async () => {
    const { updates, updater, waiting, notices } = withUpdates();
    assert.strictEqual(updater.autoDownload, true);
    const download = Promise.withResolvers<string[]>();
    updates.start();
    updater.checks[0].resolve(found(download.promise));
    await settle();
    assert.deepStrictEqual(updates.status, {
      kind: 'downloading',
      version: '7.0.0',
      percent: 0,
    });
    updater.emit('download-progress', { percent: 41.7 });
    assert.deepStrictEqual(updates.status, {
      kind: 'downloading',
      version: '7.0.0',
      percent: 41,
    });
    download.resolve([]);
    await settle();
    assert.deepStrictEqual(updates.status, { kind: 'ready', version: '7.0.0' });
    assert.deepStrictEqual(notices(), [
      `info: ${strings.messages.updateReady('7.0.0')}`,
    ]);
    assert.strictEqual(waiting().length, 0);
    updates.check(true);
    assert.strictEqual(updater.checks.length, 1);
  });

  test('leaves its notices to the shell, which keeps them for a page not ready, posting only how far it got, as a notice that came while the page reloaded after the settings were saved was lost, only the status being sent again', async () => {
    const { updates, updater, posted, notices } = withUpdates();
    updates.start();
    updater.checks[0].resolve(found(Promise.resolve([])));
    await settle();
    assert.deepStrictEqual(notices(), [
      `info: ${strings.messages.updateReady('7.0.0')}`,
    ]);
    assert.deepStrictEqual(
      posted.map((message) => message.type),
      ['update', 'update', 'update'],
    );
  });

  test('restarts into a downloaded update silently, starting the app again', async () => {
    const { updates, updater } = withUpdates();
    updates.install();
    await settle();
    assert.deepStrictEqual(updater.installs, []);
    updates.start();
    updater.checks[0].resolve(found(Promise.resolve([])));
    await settle();
    updates.install();
    await settle();
    assert.deepStrictEqual(updater.installs, [[true, true]]);
  });

  test('starts the installer once a checkout or fast-forward running is done, as the installer kills the app about a second after it starts, and with it a git the app started directly, while quitting waits for them', async () => {
    const written = Promise.withResolvers<void>();
    const { updates, updater } = withUpdates('install', () => written.promise);
    updates.start();
    updater.checks[0].resolve(found(Promise.resolve([])));
    await settle();
    updates.install();
    await settle();
    assert.deepStrictEqual(updater.installs, []);
    written.resolve();
    await settle();
    assert.deepStrictEqual(updater.installs, [[true, true]]);
  });

  test('starts the installer once when restarting into the update is asked for again while it waits, as the updater called twice installs again as the app quits, but again when asked once it started, as one that failed to start leaves the app running', async () => {
    const written = Promise.withResolvers<void>();
    const { updates, updater } = withUpdates('install', () => written.promise);
    updates.start();
    updater.checks[0].resolve(found(Promise.resolve([])));
    await settle();
    updates.install();
    updates.install();
    await settle();
    written.resolve();
    await settle();
    assert.deepStrictEqual(updater.installs, [[true, true]]);
    updates.install();
    await settle();
    assert.deepStrictEqual(updater.installs, [
      [true, true],
      [true, true],
    ]);
  });

  test('reports an update that failed to install, as the updater only emits an error and leaves the app running, such as when the deb asks for a password and it is canceled', async () => {
    const { updates, updater, waiting, notices } = withUpdates();
    updates.start();
    updater.checks[0].resolve(found(Promise.resolve([])));
    await settle();
    updates.install();
    await settle();
    updater.emit(
      'error',
      new Error('Command failed: pkexec\n    at spawnSyncLog'),
    );
    assert.deepStrictEqual(updates.status, { kind: 'failed' });
    assert.deepStrictEqual(notices().slice(1), [
      `error: ${strings.messages.couldNotInstallUpdate('7.0.0', 'Command failed: pkexec')}`,
    ]);
    assert.strictEqual(waiting().length, 1);
  });

  test('keeps an update ready when an error comes before restarting into it was asked for', async () => {
    const { updates, updater, notices } = withUpdates();
    updates.start();
    updater.checks[0].resolve(found(Promise.resolve([])));
    await settle();
    updater.emit('error', new Error('late'));
    assert.deepStrictEqual(updates.status, { kind: 'ready', version: '7.0.0' });
    assert.strictEqual(notices().length, 1);
  });

  test('answers a check from the menu with a notice, also when it joins a check already running', async () => {
    const { updates, updater, notices } = withUpdates();
    updates.start();
    updates.check(true);
    assert.strictEqual(updater.checks.length, 1);
    updater.checks[0].resolve(upToDate);
    await settle();
    assert.deepStrictEqual(notices(), [
      `info: ${strings.messages.upToDate('6.0.0')}`,
    ]);
    updates.check(true);
    updater.checks[1].resolve(found(new Promise(() => {})));
    await settle();
    assert.deepStrictEqual(notices().slice(1), [
      `info: ${strings.messages.downloadingUpdate('7.0.0')}`,
    ]);
  });

  test('keeps a failed automatic check to the log, but reports one asked for from the menu with its first line', async () => {
    const { updates, updater, waiting, notices, logged } = withUpdates();
    updates.start();
    updater.checks[0].resolve(upToDate);
    await settle();
    updates.check(false);
    updater.emit('error', new Error('offline'));
    updater.checks[1].reject(new Error('offline'));
    await settle();
    assert.deepStrictEqual(updates.status, { kind: 'upToDate' });
    assert.deepStrictEqual(notices(), []);
    assert.ok(logged.some((entry) => String(entry).includes('offline')));
    assert.strictEqual(waiting().length, 1);
    updates.check(true);
    updater.checks[2].reject(
      new Error('net::ERR_INTERNET_DISCONNECTED\n    at request'),
    );
    await settle();
    assert.deepStrictEqual(updates.status, { kind: 'failed' });
    assert.deepStrictEqual(notices(), [
      `error: ${strings.messages.couldNotCheckForUpdates('net::ERR_INTERNET_DISCONNECTED')}`,
    ]);
    assert.strictEqual(waiting().length, 1);
  });

  test('reports a failed download asked for from the menu', async () => {
    const { updates, updater, notices } = withUpdates();
    updates.check(true);
    updater.checks[0].resolve(
      found(Promise.reject(new Error('HttpError: 404'))),
    );
    await settle();
    assert.deepStrictEqual(updates.status, { kind: 'failed' });
    assert.deepStrictEqual(notices().slice(1), [
      `error: ${strings.messages.couldNotDownloadUpdate('7.0.0', 'HttpError: 404')}`,
    ]);
  });

  test('on macOS says once that an update is out, and opens its release page instead of installing it', async () => {
    const { updates, updater, opened, fire, notices } = withUpdates('notify');
    assert.strictEqual(updater.autoDownload, false);
    updates.start();
    updater.checks[0].resolve(found(null));
    await settle();
    assert.deepStrictEqual(updates.status, {
      kind: 'available',
      version: '7.0.0',
    });
    await fire();
    updater.checks[1].resolve(found(null));
    await settle();
    assert.deepStrictEqual(notices(), [
      `info: ${strings.messages.updateAvailable('7.0.0')}`,
    ]);
    updates.install();
    assert.deepStrictEqual(opened, [`${brand.releases}/tag/v7.0.0`]);
    assert.deepStrictEqual(updater.installs, []);
  });

  test('checks nothing in a copy that cannot update, saying why when asked from the menu', () => {
    const { updates, updater, waiting, notices } = withUpdates('off');
    updates.start();
    updates.check(true);
    assert.strictEqual(updater.checks.length, 0);
    assert.strictEqual(waiting().length, 0);
    assert.deepStrictEqual(updates.status, { kind: 'idle' });
    assert.deepStrictEqual(notices(), [
      `info: ${strings.messages.cannotUpdate}`,
    ]);
  });

  test('restarts to update at once while nothing holds quitting, and only once the user confirms quitting while a terminal or an unsaved file holds it, never before', () => {
    const installed: string[] = [];
    const held: (() => void)[] = [];
    const ready: UpdateStatus = { kind: 'ready', version: '2.0.0' };
    installOrAsk(
      ready,
      () => false,
      () => installed.push('free'),
    );
    installOrAsk(
      ready,
      (then) => {
        held.push(then);
        return true;
      },
      () => installed.push('held'),
    );
    assert.deepStrictEqual(installed, ['free']);
    held[0]?.();
    assert.deepStrictEqual(installed, ['free', 'held']);
  });

  test('re-checks quit guards after writesEnded resolves and recovers if writesEnded rejects', async () => {
    const written = Promise.withResolvers<void>();
    const updater = new FakeUpdater();
    const { log } = recordingLog();
    let heldRetry: (() => void) | undefined;
    let dirty = false;
    let allowed = 0;
    const updates = new Updates(
      'install',
      '6.0.0',
      updater,
      () => undefined,
      () => undefined,
      log,
      () => undefined,
      () => written.promise,
      fakeTimer().timer,
      (retry) => {
        if (dirty) {
          heldRetry = retry;
          return false;
        }
        allowed += 1;
        return true;
      },
    );
    updates.start();
    updater.checks[0].resolve(found(Promise.resolve([])));
    await settle();

    updates.install();
    dirty = true;
    written.resolve();
    await settle();
    assert.deepStrictEqual(updater.installs, []);
    assert.strictEqual(allowed, 0);
    assert.ok(heldRetry !== undefined);

    dirty = false;
    heldRetry();
    await settle();
    assert.strictEqual(allowed, 1);
    assert.deepStrictEqual(updater.installs, [[true, true]]);

    let rejectNext = true;
    const retryUpdater = new FakeUpdater();
    const retryUpdates = new Updates(
      'install',
      '6.0.0',
      retryUpdater,
      () => undefined,
      () => undefined,
      log,
      () => undefined,
      () =>
        rejectNext
          ? Promise.reject(new Error('write wait failed'))
          : Promise.resolve(),
      fakeTimer().timer,
    );
    retryUpdates.start();
    retryUpdater.checks[0].resolve(found(Promise.resolve([])));
    await settle();
    retryUpdates.install();
    await settle();
    assert.deepStrictEqual(retryUpdater.installs, []);
    rejectNext = false;
    retryUpdates.install();
    await settle();
    assert.deepStrictEqual(retryUpdater.installs, [[true, true]]);
  });

  test('never loads a lazy updater when updating is off', async () => {
    let loaded = 0;
    const { log } = recordingLog();
    const told: Notice[] = [];
    const updates = new Updates(
      'off',
      '6.0.0',
      () => {
        loaded += 1;
        return Promise.resolve(new FakeUpdater());
      },
      () => undefined,
      (notice) => told.push(notice),
      log,
      () => undefined,
      () => Promise.resolve(),
      fakeTimer().timer,
    );
    updates.start();
    updates.check(true);
    await settle();
    assert.strictEqual(loaded, 0);
    assert.deepStrictEqual(
      told.map((notice) => `${notice.level}: ${plainOf(notice.message)}`),
      [`info: ${strings.messages.cannotUpdate}`],
    );
  });

  test('loads a lazy updater once when the first check runs, configures it, and reuses it across checks and install', async () => {
    const updater = new FakeUpdater();
    let loaded = 0;
    const { log } = recordingLog();
    const { timer, fire } = fakeTimer();
    const updates = new Updates(
      'install',
      '6.0.0',
      () => {
        loaded += 1;
        return Promise.resolve(updater);
      },
      () => undefined,
      () => undefined,
      log,
      () => undefined,
      () => Promise.resolve(),
      timer,
    );
    const load = Promise.withResolvers<void>();
    updates.startAfter(load.promise);
    await settle();
    assert.strictEqual(loaded, 0);

    load.resolve();
    await settle();
    assert.strictEqual(loaded, 1);
    assert.strictEqual(updater.autoDownload, true);
    assert.strictEqual(updater.checks.length, 1);
    updater.checks[0].resolve(upToDate);
    await settle();

    await fire();
    await settle();
    assert.strictEqual(loaded, 1);
    assert.strictEqual(updater.checks.length, 2);
    const download = Promise.withResolvers<string[]>();
    updater.checks[1].resolve(found(download.promise));
    await settle();
    updater.emit('download-progress', { percent: 55.4 });
    assert.deepStrictEqual(updates.status, {
      kind: 'downloading',
      version: '7.0.0',
      percent: 55,
    });
    download.resolve([]);
    await settle();
    updates.install();
    await settle();
    assert.deepStrictEqual(updater.installs, [[true, true]]);
  });

  test('retries loading a lazy updater on the next check if loading it failed', async () => {
    const updater = new FakeUpdater();
    let loaded = 0;
    const { log } = recordingLog();
    const told: Notice[] = [];
    const { timer } = fakeTimer();
    const updates = new Updates(
      'install',
      '6.0.0',
      () => {
        loaded += 1;
        return loaded === 1
          ? Promise.reject(new Error('module missing'))
          : Promise.resolve(updater);
      },
      () => undefined,
      (notice) => told.push(notice),
      log,
      () => undefined,
      () => Promise.resolve(),
      timer,
    );
    updates.check(true);
    await settle();
    assert.strictEqual(loaded, 1);
    assert.deepStrictEqual(updates.status, { kind: 'failed' });
    assert.deepStrictEqual(
      told.map((notice) => `${notice.level}: ${plainOf(notice.message)}`),
      [`error: ${strings.messages.couldNotCheckForUpdates('module missing')}`],
    );

    updates.check(false);
    await settle();
    assert.strictEqual(loaded, 2);
    assert.strictEqual(updater.checks.length, 1);
    updater.checks[0].resolve(upToDate);
    await settle();
    assert.deepStrictEqual(updates.status, { kind: 'upToDate' });
  });

  test('resolves autoUpdater from either direct ESM named exports or CJS default namespace', () => {
    const direct = new FakeUpdater();
    const fromDefault = new FakeUpdater();
    assert.strictEqual(autoUpdaterFrom({ autoUpdater: direct }), direct);
    assert.strictEqual(
      autoUpdaterFrom({ default: { autoUpdater: fromDefault } }),
      fromDefault,
    );
    assert.throws(() => autoUpdaterFrom({}), /autoUpdater/);
  });
});
