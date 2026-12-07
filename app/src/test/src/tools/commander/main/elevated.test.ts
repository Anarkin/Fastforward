import * as assert from 'node:assert';
import * as net from 'node:net';
import { strings } from '../../../../../lib/shared/strings';
import { suite, test } from 'vitest';
import { elevatedFileSystem } from '../../../../../tools/commander/main/elevated';
import { Elevation } from '../../../../../tools/commander/main/elevation';
import type { FileSystem } from '../../../../../tools/commander/main/fileSystem';
import { runHelper } from '../../../../../tools/commander/main/helper';
import { send } from '../../../../../tools/commander/main/helperProtocol';
import type { Entry } from '../../../../../tools/commander/shared/protocol';
import { waitFor } from '../../../../helpers/fixtures';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { watchFolder } from '../../../../../lib/main/watch';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const notes: Entry = {
  name: 'notes.txt',
  folder: false,
  link: false,
  hidden: false,
  size: 5,
  modified: 1,
};

const root = process.platform === 'win32' ? 'C:\\' : '/';
const locked = process.platform === 'win32' ? 'C:\\locked' : '/locked';

const files: FileSystem = {
  list: (folder) =>
    folder === locked
      ? Promise.reject(Object.assign(new Error('denied'), { code: 'EPERM' }))
      : Promise.resolve([notes]),
  drives: () => Promise.resolve([]),
};

suite('The elevated helper of the commander', () => {
  test('lists folders for the app, failing as the folder fails, and stops once the app goes', async () => {
    let exited = false;
    const elevated = await elevatedFileSystem((address) => {
      runHelper(
        address,
        () => Promise.resolve(files),
        () => (exited = true),
      );
      return Promise.resolve(true);
    }, process.platform);
    assert.ok(elevated);

    assert.deepStrictEqual(await elevated.list(root), [notes]);
    await assert.rejects(elevated.list(locked), { code: 'EPERM' });

    elevated.close();
    await waitFor(() => exited, 'the helper to stop');
  });

  test('watches a folder for the app, telling it of changes until it stops watching', async () => {
    const folder = tempFolder('helper-watch');
    try {
      const elevated = await elevatedFileSystem((address) => {
        runHelper(
          address,
          () => Promise.resolve(files),
          () => {},
          (watched, changed) =>
            watchFolder(watched, changed, undefined, { delay: 10 }),
        );
        return Promise.resolve(true);
      }, process.platform);
      assert.ok(elevated);
      let changes = 0;
      const stop = elevated.watch(folder, () => changes++);

      let made = 0;
      await waitFor(() => {
        fs.writeFileSync(path.join(folder, `made${made++}.txt`), 'x');
        return changes > 0;
      }, 'the change to be told');

      stop();
      await new Promise((resolve) => setTimeout(resolve, 100));
      const told = changes;
      fs.writeFileSync(path.join(folder, 'later.txt'), 'x');
      await new Promise((resolve) => setTimeout(resolve, 300));
      assert.strictEqual(changes, told);
      elevated.close();
    } finally {
      removeFolder(folder);
    }
  });

  test('gives no file system when the user says no, and fails when the helper never comes', async () => {
    assert.strictEqual(
      await elevatedFileSystem(() => Promise.resolve(false), process.platform),
      undefined,
    );
    await assert.rejects(
      elevatedFileSystem(() => Promise.resolve(true), process.platform, 50),
      { message: strings.commander.helperNotConnected },
    );
  });

  test('waits for the helper only once the user has answered the prompt, as a user slow to type the password of an administrator was told the helper never came', async () => {
    const elevated = await elevatedFileSystem(
      async (address) => {
        await new Promise((resolve) => setTimeout(resolve, 700));
        runHelper(
          address,
          () => Promise.resolve(files),
          () => {},
        );
        return true;
      },
      process.platform,
      500,
    );

    assert.ok(elevated);
    assert.deepStrictEqual(await elevated.list(root), [notes]);
    elevated.close();
  });

  test('answers only the helper that knows the secret, not another program connecting first', async () => {
    let strangerClosed = false;
    const elevated = await elevatedFileSystem(async (address) => {
      const stranger = net.connect(address.pipe);
      stranger.on('close', () => (strangerClosed = true));
      stranger.on('error', () => {});
      send(stranger, { token: 'guessed' });
      await waitFor(() => strangerClosed, 'the stranger to be turned away');
      runHelper(
        address,
        () => Promise.resolve(files),
        () => {},
      );
      return true;
    }, process.platform);
    assert.ok(elevated);
    assert.deepStrictEqual(await elevated.list(root), [notes]);
    elevated.close();
  });

  test('closes a program connecting that never tells the secret in good time', async () => {
    let strangerClosed = false;
    const elevated = await elevatedFileSystem(
      async (address) => {
        const stranger = net.connect(address.pipe);
        stranger.on('close', () => (strangerClosed = true));
        stranger.on('error', () => {});
        await waitFor(() => strangerClosed, 'the silent stranger to be closed');
        runHelper(
          address,
          () => Promise.resolve(files),
          () => {},
        );
        return true;
      },
      process.platform,
      undefined,
      100,
    );
    assert.ok(elevated);
    assert.deepStrictEqual(await elevated.list(root), [notes]);
    elevated.close();
  });

  test('closes a program connecting that sends a line longer than any secret, yet takes long answers from the helper', async () => {
    let strangerClosed = false;
    const many = Array.from({ length: 2000 }, (_, at) => ({
      ...notes,
      name: `notes ${at}.txt`,
    }));
    const elevated = await elevatedFileSystem(async (address) => {
      const stranger = net.connect(address.pipe);
      stranger.on('close', () => (strangerClosed = true));
      stranger.on('error', () => {});
      stranger.write('x'.repeat(100_000));
      await waitFor(() => strangerClosed, 'the stranger to be closed');
      runHelper(
        address,
        () =>
          Promise.resolve({
            list: () => Promise.resolve(many),
            drives: () => Promise.resolve([]),
          }),
        () => {},
      );
      return true;
    }, process.platform);
    assert.ok(elevated);
    assert.deepStrictEqual(await elevated.list(root), many);
    elevated.close();
  });

  test('tells the app when the helper stops, failing what it still waited for', async () => {
    let socketOfHelper: (() => void) | undefined;
    const elevated = await elevatedFileSystem((address) => {
      const slow: FileSystem = {
        list: () => new Promise(() => {}),
        drives: () => Promise.resolve([]),
      };
      runHelper(
        address,
        () => Promise.resolve(slow),
        () => {},
      );
      socketOfHelper = () => {
        process.nextTick(() => elevated?.close());
      };
      return Promise.resolve(true);
    }, process.platform);
    assert.ok(elevated && socketOfHelper);
    const waiting = elevated.list(root);
    socketOfHelper();
    await assert.rejects(waiting, { message: strings.commander.helperGone });
    await elevated.closed;
    await assert.rejects(elevated.list(root), {
      message: strings.commander.helperGone,
    });
  });

  test('destroys a late-connecting helper after timeout and closes an in-flight Elevation helper after close()', async () => {
    let lateSocketClosed = false;
    let savedAddress:
      { readonly pipe: string; readonly token: string } | undefined;
    const attempting = elevatedFileSystem(
      (address) => {
        savedAddress = address;
        const late = net.connect(address.pipe);
        late.on('error', () => {});
        late.on('close', () => {
          lateSocketClosed = true;
        });
        return Promise.resolve(true);
      },
      process.platform,
      40,
      5000,
    );
    await assert.rejects(attempting, {
      message: strings.commander.helperNotConnected,
    });
    assert.ok(savedAddress !== undefined);
    await waitFor(() => lateSocketClosed, 'late socket destroyed on timeout');

    const immediateGone = await elevatedFileSystem(async (address) => {
      const quick = net.connect(address.pipe);
      await new Promise<void>((resolve) => quick.once('connect', resolve));
      send(quick, { token: address.token });
      quick.end();
      await new Promise<void>((resolve) => quick.once('close', resolve));
      return true;
    }, process.platform);
    assert.ok(immediateGone !== undefined);
    await immediateGone.closed;
    await assert.rejects(immediateGone.list(root), {
      message: strings.commander.helperGone,
    });

    let lateClosed = false;
    let resolveHelper: ((value: unknown) => void) | undefined;
    const pendingHelper = new Promise<unknown>((resolve) => {
      resolveHelper = resolve;
    });
    const fakeElevated = {
      list: () => Promise.resolve([]),
      drives: () => Promise.resolve([]),
      watch: () => () => {},
      closed: new Promise<void>(() => {}),
      close: () => {
        lateClosed = true;
      },
    };
    const sides = {
      shownPane: () => ({
        tab: 't1',
        side: 'left' as const,
        pane: { denied: root },
      }),
      panes: new Map(),
      pageShowing: () => undefined,
    };
    const elevation = new Elevation(
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      { elevate: () => pendingHelper } as unknown as ConstructorParameters<
        typeof Elevation
      >[0],
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      sides as unknown as ConstructorParameters<typeof Elevation>[1],
      // oxlint-disable-next-line typescript/no-unsafe-type-assertion
      { list: () => Promise.resolve() } as unknown as ConstructorParameters<
        typeof Elevation
      >[2],
      {
        shell: () =>
          // oxlint-disable-next-line typescript/no-unsafe-type-assertion
          ({
            notice: () => {},
            page: () => undefined,
          }) as unknown as ReturnType<
            ConstructorParameters<typeof Elevation>[3]['shell']
          >,
      },
    );
    const elevating = elevation.elevate(
      { post: () => {}, disposed: false },
      't1',
      'left',
    );
    elevation.close();
    resolveHelper?.(fakeElevated);
    await elevating;
    assert.strictEqual(lateClosed, true);
    assert.strictEqual(elevation.current, undefined);
  });
});
