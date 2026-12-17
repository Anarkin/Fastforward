import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { Archives } from '../../../../../tools/commander/main/archives';
import type {
  ArchiveAccess,
  OpenedArchive,
} from '../../../../../tools/commander/main/archives';
import { ArchiveTree } from '../../../../../tools/commander/main/archiveTree';
import { movedOut } from '../../../../../tools/commander/main/movedOut';
import { unpackingFirst } from '../../../../../tools/commander/main/unpacking';
import type { TransferListener } from '../../../../../tools/commander/main/transfers';
import type { ArchiveReader } from '../../../../../tools/commander/main/archiveReader';
import { item, notPacked, readerOf } from './archivesFixtures';
import { commander, tab } from './commanderFixtures';
import { CommanderPage } from './fakePage';
import { at, file, folder as folderEntry, root } from './entryFixtures';
import { archiveItem, zipped } from './fakeArchives';
import { withCopiesFolder, commanderInArchive } from './copiesFixtures';

const stubArchives = (overrides: Partial<ArchiveAccess>): ArchiveAccess => ({
  open: () => Promise.reject(new Error('not used')),
  openInside: () => Promise.reject(new Error('not used')),
  usePassword: () => {},
  hasPassword: () => false,
  pack: () => Promise.reject(new Error('not used')),
  remove: () => Promise.reject(new Error('not used')),
  rename: () => Promise.reject(new Error('not used')),
  addFolder: () => Promise.reject(new Error('not used')),
  addItems: () => Promise.reject(new Error('not used')),
  test: () => Promise.reject(new Error('not used')),
  unchangeable: () => undefined,
  within: () => undefined,
  fileHolding: () => Promise.resolve(undefined),
  extract: () => Promise.reject(new Error('not used')),
  ...overrides,
});

suite('Commander archive safety invariants', () => {
  let folder: string;
  let works: number;
  const workFolder = () => {
    const work = path.join(folder, `work-${++works}`);
    fs.mkdirSync(work);
    return Promise.resolve(work);
  };

  beforeEach(() => {
    folder = tempFolder('archive-safety');
    works = 0;
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('stages root additions through linkedTree so symlink cycles and external links are skipped at archive root', async () => {
    const zip = path.join(folder, 'root-cycle.zip');
    const source = path.join(folder, 'src');
    const dir = path.join(source, 'dir');
    const outside = path.join(folder, 'outside');
    fs.writeFileSync(zip, 'zip');
    fs.mkdirSync(dir, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(dir, 'ok.txt'), 'ok');
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret');
    fs.symlinkSync(dir, path.join(dir, 'loop'), 'junction');
    fs.symlinkSync(outside, path.join(dir, 'escape'), 'junction');
    const stagedRoots: string[] = [];
    const stagedDirEntries: string[] = [];
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      remove: notPacked,
      rename: notPacked,
      list: () => Promise.resolve({ kind: 'listed', items: [] }),
      extract: () => Promise.resolve(undefined),
      add: (_file, staged) => {
        stagedRoots.push(staged);
        stagedDirEntries.push(...fs.readdirSync(path.join(staged, 'dir')));
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, process.platform, workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    const result = await archives.addItems(opened.archive, [], source, ['dir']);

    assert.deepStrictEqual(result, {
      kind: 'packed',
      warning: strings.commander.skippedInArchive(2),
    });
    assert.notStrictEqual(stagedRoots[0], source);
    assert.deepStrictEqual(stagedDirEntries, ['ok.txt']);
  });

  test('preserves read-only source file mode when staging root additions on Windows', async () => {
    const zip = path.join(folder, 'ro-source.zip');
    const source = path.join(folder, 'ro-src');
    const roFile = path.join(source, 'locked.txt');
    fs.writeFileSync(zip, 'zip');
    fs.mkdirSync(source, { recursive: true });
    fs.writeFileSync(roFile, 'readonly');
    const oldTime = new Date(Date.UTC(2020, 0, 2));
    fs.utimesSync(roFile, oldTime, oldTime);
    fs.chmodSync(roFile, 0o444);
    let stagedMode = 0;
    let stagedMtime = 0;
    let stagedNlink = 0;
    const reader: ArchiveReader = {
      pack: notPacked,
      test: notPacked,
      remove: notPacked,
      rename: notPacked,
      list: () => Promise.resolve({ kind: 'listed', items: [] }),
      extract: () => Promise.resolve(undefined),
      add: (_file, staged) => {
        const stats = fs.statSync(path.join(staged, 'locked.txt'));
        stagedMode = stats.mode;
        stagedMtime = stats.mtimeMs;
        stagedNlink = stats.nlink;
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, process.platform, workFolder);
    const opened = await archives.open(zip);
    assert.ok(opened.kind === 'opened');

    try {
      const result = await archives.addItems(opened.archive, [], source, [
        'locked.txt',
      ]);
      assert.deepStrictEqual(result, { kind: 'packed' });
      assert.strictEqual(stagedMode & 0o200, 0);
      assert.strictEqual(stagedMtime, oldTime.getTime());
      if (process.platform === 'win32') {
        assert.strictEqual(stagedNlink, 1);
      }
      assert.strictEqual(fs.statSync(roFile).mode & 0o200, 0);
    } finally {
      fs.chmodSync(roFile, 0o666);
    }
  });

  test('re-verifies passwords across archive version changes, refuses non-needsPassword test errors, and checks 0-byte-only encrypted archives', async () => {
    const zip = path.join(folder, 'secret.zip');
    fs.writeFileSync(zip, 'v1');
    fs.writeFileSync(path.join(folder, 'new.txt'), 'payload');
    let currentItems = [{ ...item('locked.txt'), encrypted: true }];
    let testMode: 'ok' | 'wrong' | 'corrupt' = 'ok';
    const tested: {
      readonly password?: string;
      readonly only?: string;
    }[] = [];
    let addCalls = 0;
    const reader: ArchiveReader = {
      ...readerOf({}).reader,
      list: () => Promise.resolve({ kind: 'listed', items: currentItems }),
      test: (_file, { password, only }) => {
        tested.push({
          ...(password !== undefined && { password }),
          ...(only !== undefined && { only: only.path }),
        });
        if (testMode === 'corrupt') {
          return Promise.resolve({ kind: 'refused', reason: 'Corrupt header' });
        }
        if (testMode === 'wrong') {
          return Promise.resolve({
            kind: 'refused',
            reason: 'Wrong password?',
            needsPassword: true,
          });
        }
        return Promise.resolve({ kind: 'packed' });
      },
      add: () => {
        addCalls += 1;
        return Promise.resolve({ kind: 'packed' });
      },
    };
    const archives = new Archives(reader, process.platform, workFolder);
    const first = await archives.open(zip);
    assert.ok(first.kind === 'opened');
    archives.usePassword(zip, 'oldpass');
    assert.deepStrictEqual(
      await archives.addItems(first.archive, [], folder, ['new.txt']),
      { kind: 'packed' },
    );
    assert.strictEqual(addCalls, 1);

    fs.writeFileSync(zip, 'v2-replaced-with-new-password');
    testMode = 'wrong';
    const staleReplaced = await archives.addItems(first.archive, [], folder, [
      'new.txt',
    ]);
    assert.ok(
      staleReplaced.kind === 'refused' && staleReplaced.needsPassword === true,
    );
    assert.deepStrictEqual(tested.at(-1), { password: 'oldpass' });
    assert.strictEqual(addCalls, 1);

    const second = await archives.open(zip);
    assert.ok(second.kind === 'opened');
    const replaced = await archives.addItems(second.archive, [], folder, [
      'new.txt',
    ]);
    assert.ok(replaced.kind === 'refused' && replaced.needsPassword === true);
    assert.strictEqual(addCalls, 1);

    testMode = 'corrupt';
    const corrupt = await archives.addItems(second.archive, [], folder, [
      'new.txt',
    ]);
    assert.deepStrictEqual(corrupt, {
      kind: 'refused',
      reason: 'Corrupt header',
    });
    assert.strictEqual(addCalls, 1);

    testMode = 'wrong';
    const afterCorrupt = await archives.addItems(second.archive, [], folder, [
      'new.txt',
    ]);
    assert.ok(
      afterCorrupt.kind === 'refused' && afterCorrupt.needsPassword === true,
    );
    assert.strictEqual(addCalls, 1);

    fs.writeFileSync(zip, 'v3-only-empty-encrypted');
    currentItems = [{ ...item('empty.txt', { size: 0 }), encrypted: true }];
    const emptyOpened = await archives.open(zip);
    assert.ok(emptyOpened.kind === 'opened');
    const emptyRefused = await archives.addItems(
      emptyOpened.archive,
      [],
      folder,
      ['new.txt'],
    );
    assert.ok(
      emptyRefused.kind === 'refused' && emptyRefused.needsPassword === true,
    );
    assert.strictEqual(addCalls, 1);
    assert.deepStrictEqual(tested.at(-1), { password: 'oldpass' });
  });

  test('does not delete duplicate archive entries in movedOut when an auto-renamed copy remains in staging', () => {
    const tree = new ArchiveTree(
      [item('dup.txt', { size: 5 }), item('dup.txt', { size: 5 })],
      'linux',
    );
    const branch = tree.branch([], 'dup.txt');
    assert.ok(branch !== undefined);
    const before = new Map<string, number | undefined>([
      ['dup.txt', 5],
      ['dup_1.txt', 5],
    ]);
    const after = new Set<string>(['dup_1.txt']);

    const result = movedOut([branch], before, after, false, 'linux');

    assert.deepStrictEqual(result.paths, []);
    assert.strictEqual(result.unmatched, 1);

    const fileBeforeFolder = new ArchiveTree(
      [item('foo', { size: 5 }), item('foo/bar.txt', { size: 3 })],
      'linux',
    );
    const fooBranch = fileBeforeFolder.branch([], 'foo');
    assert.ok(fooBranch !== undefined);
    assert.strictEqual(fooBranch.duplicate, true);
    const fooResult = movedOut(
      [fooBranch],
      new Map<string, number | undefined>([
        ['foo', undefined],
        [path.join('foo', 'bar.txt'), 3],
        ['foo_1', 5],
      ]),
      new Set<string>(['foo_1']),
      false,
      'linux',
    );
    assert.deepStrictEqual(fooResult.paths, ['foo/bar.txt']);
  });

  test('refuses moving out a folder whose descendant would overwrite the source archive file', async () => {
    const { tool, page, send, archived, notices, transfers, settled } =
      commander({
        [root]: [folderEntry('sub')],
        [at('sub')]: [file('a.zip')],
      });
    archived.set(at('sub', 'a.zip'), [archiveItem('sub/a.zip')]);
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'left', name: 'sub' });
    await send({
      type: 'enterArchive',
      tab: '1',
      side: 'left',
      folder: at('sub'),
      name: 'a.zip',
    });

    await send({
      type: 'transfer',
      tab: '1',
      side: 'left',
      folder: at('sub', 'a.zip'),
      names: ['sub'],
      target: root,
      move: true,
    });
    await settled();

    assert.deepStrictEqual(transfers, []);
    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: strings.commander.overItsArchive(at('sub', 'a.zip')),
      },
    ]);
  });

  suite('IPC page validation for archive password and update prompts', () => {
    let copiesFolder: string;

    withCopiesFolder((made) => {
      copiesFolder = made;
    });

    test('ignores password answers sent from another page', async () => {
      const { tool, page, send, archived, secrets, viewed } =
        await commanderInArchive(copiesFolder);
      archived.set(at('a.zip'), [
        ...zipped,
        { ...archiveItem('secret.txt'), encrypted: true },
      ]);
      secrets.set(at('a.zip'), 'right');
      await send({ type: 'reread', tab: '1', side: 'right' });

      const otherPage = new CommanderPage();
      const viewing = send({
        type: 'view',
        tab: '1',
        side: 'right',
        name: 'secret.txt',
      });
      await waitFor(
        () => page.of('askPassword').length === 1,
        'password prompt on page A',
      );
      const ask = page.of('askPassword')[0]?.ask ?? 0;

      await tool.receive(otherPage, {
        type: 'password',
        ask,
        password: 'wrong',
      });
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.strictEqual(page.of('askPassword').length, 1);
      assert.strictEqual(viewed.length, 0);

      await send({ type: 'password', ask, password: 'right' });
      await viewing;
      assert.strictEqual(viewed.length, 1);
    });

    test('ignores updateArchive answers from another page or for a non-head queued ask', async () => {
      const made = await commanderInArchive(copiesFolder);
      const { tool, page, send, opened, change, notices } = made;
      await send({ type: 'open', tab: '1', side: 'right', name: 'docs' });
      await send({ type: 'open', tab: '1', side: 'right', name: 'readme.md' });
      await send({ type: 'open', tab: '1', side: 'right', name: '..' });
      await send({ type: 'open', tab: '1', side: 'right', name: 'top.txt' });
      const [firstCopy, secondCopy] = opened;
      assert.ok(firstCopy !== undefined && secondCopy !== undefined);

      fs.writeFileSync(firstCopy, 'changed-1');
      await change(path.dirname(firstCopy));
      await waitFor(
        () => page.of('askUpdate').length === 1,
        'first update prompt',
      );
      fs.writeFileSync(secondCopy, 'changed-2');
      await change(path.dirname(secondCopy));
      await new Promise((resolve) => setTimeout(resolve, 20));

      const otherPage = new CommanderPage();
      await tool.receive(otherPage, {
        type: 'updateArchive',
        ask: 1,
        update: true,
      });
      await send({ type: 'updateArchive', ask: 2, update: true });
      await new Promise((resolve) => setTimeout(resolve, 20));
      assert.strictEqual(made.changedInArchives.length, 0);
      assert.strictEqual(notices.length, 0);

      await send({ type: 'updateArchive', ask: 1, update: false });
      await waitFor(
        () => page.of('askUpdate').length === 2,
        'second update prompt shown after head answered',
      );
      assert.strictEqual(page.of('askUpdate')[1]?.ask, 2);
      await send({ type: 'updateArchive', ask: 2, update: false });
      await made.settled();
    });

    test('removes read-only viewed archive copies when the tab closes', async () => {
      const made = await commanderInArchive(copiesFolder);
      const { tool, send, viewed, settled } = made;
      await send({ type: 'view', tab: '1', side: 'right', name: 'top.txt' });
      const [copy] = viewed;
      assert.ok(copy !== undefined);
      const copyDir = path.dirname(copy);
      fs.chmodSync(copy, 0o444);
      if (process.platform !== 'win32') {
        fs.chmodSync(copyDir, 0o555);
      }

      tool.viewClosed(copy);
      await settled();

      assert.strictEqual(fs.existsSync(copyDir), false);
    });
  });

  test('unpackingFirst awaits active extract and post-move remove cleanup and removes read-only staging on dispose', async () => {
    const sampleArchive: OpenedArchive = {
      file: path.join(folder, 'sample.zip'),
      version: '1',
      source: path.join(folder, 'sample.zip'),
      tree: new ArchiveTree([], process.platform),
    };
    const listeners: TransferListener[] = [];
    const connect = (listening: TransferListener) => {
      listeners.push(listening);
      return { send: () => {}, dispose: () => {} };
    };
    const plan = {
      sources: [path.join(sampleArchive.file, 'sub')],
      target: path.join(folder, 'out'),
      move: true,
    };

    const finishExtract = Promise.withResolvers<void>();
    let extractCleaned = false;
    const phase1 = unpackingFirst(
      {
        archives: stubArchives({
          extract: async (_archive, _paths, options) => {
            await new Promise<void>((resolve) => {
              options?.signal?.addEventListener('abort', () => resolve(), {
                once: true,
              });
            });
            await finishExtract.promise;
            extractCleaned = true;
            throw new Error('The operation was aborted');
          },
        }),
        archive: sampleArchive,
        paths: ['sub'],
        depth: 0,
        withoutFolders: false,
        files: 1,
        bytes: 1,
      },
      connect,
    )({ event: () => {}, stopped: () => {} });
    phase1.send({ type: 'start', plan });
    phase1.dispose();
    let phase1Ended = false;
    const waitPhase1 = phase1.ended?.then(() => {
      phase1Ended = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(phase1Ended, false);
    finishExtract.resolve();
    await waitPhase1;
    assert.strictEqual(extractCleaned, true);

    const finishRemove = Promise.withResolvers<void>();
    const removeStarted = Promise.withResolvers<void>();
    let removeCleaned = false;
    const work = path.join(folder, 'ro-stage');
    fs.mkdirSync(path.join(work, 'sub'), { recursive: true });
    fs.writeFileSync(path.join(work, 'sub', 'a.txt'), 'a');
    const tree = new ArchiveTree(
      [item('sub/a.txt', { size: 1 })],
      process.platform,
    );
    const rootBranch = tree.branch([], 'sub');
    assert.ok(rootBranch !== undefined);
    const phase3 = unpackingFirst(
      {
        archives: stubArchives({
          extract: () => Promise.resolve({ kind: 'extracted', folder: work }),
          remove: async (_archive, _paths, options) => {
            removeStarted.resolve();
            await new Promise<void>((resolve) => {
              options?.signal?.addEventListener('abort', () => resolve(), {
                once: true,
              });
            });
            await finishRemove.promise;
            removeCleaned = true;
            throw new Error('The operation was aborted');
          },
        }),
        archive: sampleArchive,
        paths: ['sub'],
        depth: 0,
        withoutFolders: false,
        files: 1,
        bytes: 1,
        moving: { roots: [rootBranch], platform: process.platform },
      },
      connect,
    )({ event: () => {}, stopped: () => {} });
    phase3.send({ type: 'start', plan });
    await waitFor(() => listeners.length === 1, 'phase3 transfer to start');
    fs.rmSync(path.join(work, 'sub'), { recursive: true, force: true });
    const roLeftover = path.join(work, 'leftover');
    fs.mkdirSync(roLeftover);
    fs.writeFileSync(path.join(roLeftover, 'ro.txt'), 'x');
    fs.chmodSync(path.join(roLeftover, 'ro.txt'), 0o444);
    if (process.platform !== 'win32') {
      fs.chmodSync(roLeftover, 0o555);
    }
    listeners[0]?.event({ type: 'done', stopped: false });
    await removeStarted.promise;
    phase3.dispose();
    let phase3Ended = false;
    const waitPhase3 = phase3.ended?.then(() => {
      phase3Ended = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(phase3Ended, false);
    assert.strictEqual(removeCleaned, false);
    finishRemove.resolve();
    await waitPhase3;
    assert.strictEqual(removeCleaned, true);
    assert.strictEqual(fs.existsSync(work), false);

    const lateStage = path.join(folder, 'late-stage');
    fs.mkdirSync(lateStage, { recursive: true });
    fs.writeFileSync(path.join(lateStage, 'a.txt'), 'a');
    const finishLateExtract = Promise.withResolvers<void>();
    const lateExtract = unpackingFirst(
      {
        archives: stubArchives({
          extract: async () => {
            await finishLateExtract.promise;
            return { kind: 'extracted', folder: lateStage };
          },
        }),
        archive: sampleArchive,
        paths: ['a.txt'],
        depth: 0,
        withoutFolders: false,
        files: 1,
        bytes: 1,
      },
      connect,
    )({ event: () => {}, stopped: () => {} });
    lateExtract.send({ type: 'start', plan });
    lateExtract.dispose();
    finishLateExtract.resolve();
    await lateExtract.ended;
    assert.strictEqual(fs.existsSync(lateStage), false);
  });
});
