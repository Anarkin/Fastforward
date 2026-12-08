import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import {
  Archives,
  type ArchiveAccess,
  type Opening,
} from '../../../../../tools/commander/main/archives';
import type { ArchiveListing } from '../../../../../tools/commander/main/archiveReader';
import { FakeStore } from '../../../../helpers/fakeStore';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { item, readerOf } from './archivesFixtures';
import { commander, tab, type Listed } from './commanderFixtures';
import { at, file, folder, root } from './entryFixtures';
import { archiveItem, zipped } from './fakeArchives';

function gateOpen(
  archives: ArchiveAccess,
  target: string,
  originalOpen: ArchiveAccess['open'],
  result?: Opening,
) {
  const started = Promise.withResolvers<void>();
  const gate = Promise.withResolvers<void>();
  let aborted = false;
  archives.open = async (openingFile, signal) => {
    if (openingFile === target) {
      signal?.addEventListener('abort', () => {
        aborted = true;
      });
      started.resolve();
      await gate.promise;
      if (result !== undefined) {
        return result;
      }
    }
    return originalOpen(openingFile, signal);
  };
  return {
    started: started.promise,
    release: () => gate.resolve(),
    aborted: () => aborted,
  };
}

suite('Commander listing lifecycle on close, quit, and navigation', () => {
  let workRoot: string;
  let works: number;

  const workFolder = () => {
    const work = path.join(workRoot, `work-${++works}`);
    fs.mkdirSync(work);
    return Promise.resolve(work);
  };

  const workLeft = () =>
    fs
      .readdirSync(workRoot)
      .filter((name) => name.startsWith('work-'))
      .toSorted();

  beforeEach(() => {
    workRoot = tempFolder('commander-lifecycle');
    works = 0;
  });

  afterEach(() => {
    vi.useRealTimers();
    removeFolder(workRoot);
  });

  test('does not re-persist a closed tab, post stale errors, continue repository scans, or fire reading timers after close', async () => {
    const folderGate = Promise.withResolvers<readonly []>();
    const errorGate = Promise.withResolvers<readonly []>();
    const repoGate = Promise.withResolvers<void>();
    const listed: Record<string, Listed> = {
      [root]: [
        folder('slow'),
        folder('denied'),
        folder('repoA'),
        folder('repoB'),
      ],
      [at('slow')]: folderGate.promise,
      [at('denied')]: errorGate.promise,
    };
    const made = commander(listed);
    made.repositoriesHeld.until = repoGate.promise;
    const showing = made.tool.show(made.page, tab);
    await waitFor(
      () => made.repositoriesAsked.length > 0,
      'repository scan to start',
    );
    await showing;

    const askedBeforeClose = made.repositoriesAsked.length;
    vi.useFakeTimers();
    const opening = made.send({
      type: 'open',
      tab: '1',
      side: 'left',
      name: 'slow',
    });
    const failing = made.send({
      type: 'open',
      tab: '1',
      side: 'right',
      name: 'denied',
    });
    await Promise.resolve();
    await Promise.resolve();
    assert.ok(made.listings.has(at('slow')) && made.listings.has(at('denied')));
    made.tool.closed(made.page, tab);
    await vi.advanceTimersByTimeAsync(1_000);
    vi.useRealTimers();

    repoGate.resolve();
    folderGate.resolve([]);
    errorGate.reject(Object.assign(new Error('denied'), { code: 'EPERM' }));
    await Promise.all([opening, failing]);
    await made.settled();

    assert.strictEqual(made.repositoriesAsked.length, askedBeforeClose);
    assert.deepStrictEqual(made.page.of('reading'), []);
    assert.deepStrictEqual(made.state.get('sides') ?? {}, {});
    assert.deepStrictEqual(made.page.of('noAccess'), []);
    assert.deepStrictEqual(made.notices, []);
  });

  test('aborts in-flight archive opens and password prompts on tab close with cancelPassword and clean kept release', async () => {
    const made = commander({ [root]: [file('a.zip')] });
    made.archived.set(at('a.zip'), [...zipped]);
    await made.tool.show(made.page, tab);

    const originalOpen = made.archives.open.bind(made.archives);
    const open = gateOpen(made.archives, at('a.zip'), originalOpen);

    const entering = made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });
    await open.started;
    made.tool.closed(made.page, tab);
    assert.strictEqual(open.aborted(), true);
    open.release();
    await entering;
    await made.settled();

    assert.deepStrictEqual(made.releasedArchives, [
      { candidates: [at('a.zip')], kept: [] },
    ]);
    assert.deepStrictEqual(made.state.get('sides') ?? {}, {});

    const lockedCase = commander({ [root]: [file('locked.zip')] });
    lockedCase.archived.set(at('locked.zip'), [archiveItem('secret.txt')]);
    lockedCase.secrets.set(at('locked.zip'), 'pw');
    await lockedCase.tool.show(lockedCase.page, tab);
    const asking = lockedCase.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'locked.zip',
    });
    await waitFor(
      () => lockedCase.page.of('askPassword').length === 1,
      'password prompt for encrypted archive',
    );
    const ask = lockedCase.page.of('askPassword')[0]?.ask;
    lockedCase.tool.closed(lockedCase.page, tab);
    await asking;
    assert.deepStrictEqual(lockedCase.page.of('cancelPassword'), [
      { type: 'cancelPassword', ask },
    ]);
  });

  test('bails cleanly when aborted right before or right after passwordGiven in openFor', async () => {
    const made = commander({ [root]: [file('locked.zip')] });
    made.archived.set(at('locked.zip'), [archiveItem('secret.txt')]);
    made.secrets.set(at('locked.zip'), 'pw');
    await made.tool.show(made.page, tab);

    const originalOpen = made.archives.open.bind(made.archives);
    const firstAttempt = gateOpen(
      made.archives,
      at('locked.zip'),
      originalOpen,
    );

    const enteringBeforePrompt = made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'locked.zip',
    });
    await firstAttempt.started;
    made.tool.closed(made.page, tab);
    firstAttempt.release();
    await enteringBeforePrompt;
    assert.deepStrictEqual(made.page.of('askPassword'), []);

    const second = commander({
      [root]: [file('locked.zip'), folder('other')],
      [at('other')]: [],
    });
    second.archived.set(at('locked.zip'), [archiveItem('secret.txt')]);
    second.secrets.set(at('locked.zip'), 'pw');
    await second.tool.show(second.page, tab);
    let openCalls = 0;
    const secondOpen = second.archives.open.bind(second.archives);
    second.archives.open = (openingFile, signal) => {
      openCalls++;
      return secondOpen(openingFile, signal);
    };
    const enteringAfterPrompt = second.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'locked.zip',
    });
    await waitFor(
      () => second.page.of('askPassword').length === 1,
      'password prompt before answer',
    );
    const ask = second.page.of('askPassword')[0]?.ask ?? 0;
    const openCallsBeforeAnswer = openCalls;
    await second.send({ type: 'password', ask, password: 'pw' });
    second.tool.closed(second.page, tab);
    await enteringAfterPrompt;
    assert.strictEqual(openCalls, openCallsBeforeAnswer);
  });

  test('releases pane, watched, and edited archives, cancels passwords and repo scans, and ignores late listings on quit', async () => {
    const folderGate = Promise.withResolvers<readonly []>();
    const repoGate = Promise.withResolvers<void>();
    const made = commander({
      [root]: [
        file('a.zip'),
        file('b.zip'),
        file('edited.zip'),
        file('locked.zip'),
        folder('slow'),
        folder('repoA'),
      ],
      [at('slow')]: folderGate.promise,
    });
    made.copies.folder = workRoot;
    made.archived.set(at('a.zip'), [...zipped]);
    made.archived.set(at('b.zip'), [...zipped]);
    made.archived.set(at('edited.zip'), [...zipped]);
    made.archived.set(at('locked.zip'), [
      { ...archiveItem('secret.txt'), encrypted: true },
    ]);
    made.secrets.set(at('locked.zip'), 'pw');
    const secondTab = { id: '2', tool: 'commander' as const };
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'edited.zip',
    });
    await made.send({
      type: 'editFile',
      tab: '1',
      side: 'right',
      name: 'top.txt',
    });
    await made.send({ type: 'open', tab: '1', side: 'right', name: '..' });
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'left',
      name: 'a.zip',
    });
    await made.settled();

    const openingFolder = made.send({
      type: 'open',
      tab: '1',
      side: 'right',
      name: 'slow',
    });
    await waitFor(
      () => made.listings.has(at('slow')),
      'slow folder listing to start before quit',
    );

    made.repositoriesHeld.until = repoGate.promise;
    await made.tool.show(made.page, secondTab);
    made.releasedArchives.length = 0;

    const originalOpen = made.archives.open.bind(made.archives);
    const bOpen = gateOpen(made.archives, at('b.zip'), originalOpen);

    await made.send({
      type: 'enterArchive',
      tab: '2',
      side: 'left',
      name: 'locked.zip',
    });
    const viewingLocked = made.send({
      type: 'view',
      tab: '2',
      side: 'left',
      name: 'secret.txt',
    });
    await waitFor(
      () => made.page.of('askPassword').length === 1,
      'non-openFor password prompt before quit',
    );
    const entering = made.send({
      type: 'enterArchive',
      tab: '2',
      side: 'right',
      name: 'b.zip',
    });
    await bOpen.started;

    const askedReposBeforeQuit = made.repositoriesAsked.length;
    made.tool.quit();
    assert.strictEqual(bOpen.aborted(), true);
    const quitRelease = made.releasedArchives.at(-1);
    assert.ok(quitRelease !== undefined);
    assert.deepStrictEqual(quitRelease.kept, []);
    assert.ok(quitRelease.candidates.includes(at('a.zip')));
    assert.ok(quitRelease.candidates.includes(at('edited.zip')));

    repoGate.resolve();
    bOpen.release();
    folderGate.resolve([]);
    await Promise.all([entering, openingFolder, viewingLocked]);
    await made.settled();

    assert.strictEqual(made.repositoriesAsked.length, askedReposBeforeQuit);
    assert.ok(
      made.releasedArchives.some(
        (each) =>
          each.candidates.includes(at('b.zip')) && each.kept.length === 0,
      ),
    );
    assert.deepStrictEqual(made.state.get('sides') ?? {}, {
      '1': { left: at('a.zip'), right: root },
      '2': { left: at('locked.zip') },
    });
  });

  test('cancels pending non-openFor password prompts when a disposed page hides even if Commander is not shown on it', async () => {
    const made = commander({ [root]: [file('locked.zip')] });
    made.copies.folder = workRoot;
    made.archived.set(at('locked.zip'), [
      { ...archiveItem('secret.txt'), encrypted: true },
    ]);
    made.secrets.set(at('locked.zip'), 'pw');
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'locked.zip',
    });

    const viewing = made.send({
      type: 'view',
      tab: '1',
      side: 'right',
      name: 'secret.txt',
    });
    await waitFor(
      () => made.page.of('askPassword').length === 1,
      'password prompt from archive view',
    );
    made.tool.hide(made.page);
    made.page.disposed = true;
    made.tool.hide(made.page);
    await viewing;
    assert.strictEqual(made.page.of('cancelPassword').length, 0);
  });

  test('real Archives keeps in-flight archives pinned across concurrent goTo and cross-tab close', async () => {
    const tarGz = path.join(workRoot, 'a.tar.gz');
    fs.writeFileSync(tarGz, 'compressed');
    const { reader } = readerOf({
      'a.tar.gz': { kind: 'listed', items: [item('a.tar')] },
      'a.tar': {
        kind: 'listed',
        items: [item('docs/readme.md'), item('docs/deep/note.txt')],
      },
    });
    const realArchives = new Archives(reader, 'linux', workFolder);
    const made = commander(
      { [workRoot]: [file('a.tar.gz')] },
      [],
      undefined,
      new FakeStore(),
      'linux',
      realArchives,
    );
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'goTo',
      tab: '1',
      side: 'right',
      folder: root,
      to: workRoot,
    });

    const firstHidden = Promise.withResolvers<void>();
    const secondHidden = Promise.withResolvers<void>();
    const firstHiddenStarted = Promise.withResolvers<void>();
    const secondHiddenStarted = Promise.withResolvers<void>();
    const docsPath = path.join(tarGz, 'docs');
    const deepPath = path.join(tarGz, 'docs', 'deep');
    const originalHidden = made.fileSystem.hidden.bind(made.fileSystem);
    made.fileSystem.hidden = async (each) => {
      if (each === docsPath) {
        firstHiddenStarted.resolve();
        await firstHidden.promise;
      } else if (each === deepPath) {
        secondHiddenStarted.resolve();
        await secondHidden.promise;
      }
      return originalHidden(each);
    };

    const first = made.send({
      type: 'goTo',
      tab: '1',
      side: 'right',
      folder: workRoot,
      to: docsPath,
    });
    await firstHiddenStarted.promise;
    const second = made.send({
      type: 'goTo',
      tab: '1',
      side: 'right',
      folder: workRoot,
      to: deepPath,
    });
    await secondHiddenStarted.promise;

    firstHidden.resolve();
    await first;
    await made.settled();
    assert.ok(realArchives.within(deepPath) !== undefined);
    assert.strictEqual(workLeft().length, 1);

    secondHidden.resolve();
    await second;
    await made.settled();
    assert.ok(realArchives.within(deepPath) !== undefined);
    assert.strictEqual(workLeft().length, 1);

    const secondTab = { id: '2', tool: 'commander' as const };
    await made.tool.show(made.page, secondTab);
    await made.send({
      type: 'goTo',
      tab: '2',
      side: 'right',
      folder: root,
      to: workRoot,
    });
    const originalOpen = realArchives.open.bind(realArchives);
    const tab2Open = gateOpen(realArchives, tarGz, originalOpen);
    const enteringTab2 = made.send({
      type: 'enterArchive',
      tab: '2',
      side: 'right',
      name: 'a.tar.gz',
    });
    await tab2Open.started;
    made.tool.closed(made.page, tab);
    await made.settled();
    assert.ok(realArchives.within(tarGz) !== undefined);
    assert.strictEqual(workLeft().length, 1);
    tab2Open.release();
    await enteringTab2;
    await made.settled();
    assert.ok(realArchives.within(tarGz) !== undefined);
    made.tool.closed(made.page, secondTab);
    await made.settled();
    assert.strictEqual(realArchives.within(tarGz), undefined);
    assert.deepStrictEqual(workLeft(), []);
  });

  test('real Archives evicts outer and nested work folders when restored archive path closes, stops, misses, or is superseded', async () => {
    const outerTarGz = path.join(workRoot, 'outer.tar.gz');
    fs.writeFileSync(outerTarGz, 'compressed');
    const innerZip = path.join(outerTarGz, 'inner.zip');
    const nestedDocs = path.join(innerZip, 'docs');
    const entries: Record<string, ArchiveListing> = {
      'outer.tar.gz': { kind: 'listed', items: [item('outer.tar')] },
      'outer.tar': { kind: 'listed', items: [item('inner.zip')] },
      'inner.zip': { kind: 'listed', items: [item('docs/a.txt')] },
    };

    const { reader } = readerOf(entries);
    const realArchives = new Archives(reader, 'linux', workFolder);
    const savedState = new FakeStore();
    await savedState.update('sides', {
      '1': { left: workRoot, right: nestedDocs },
    });
    const made = commander(
      { [workRoot]: [file('outer.tar.gz')] },
      [],
      undefined,
      savedState,
      'linux',
      realArchives,
    );

    let aborted = false;
    const nestedStarted = Promise.withResolvers<void>();
    const nestedGate = Promise.withResolvers<void>();
    const originalOpenInside = realArchives.openInside.bind(realArchives);
    realArchives.openInside = async (inside, outer, itemPath, signal) => {
      signal?.addEventListener('abort', () => {
        aborted = true;
      });
      nestedStarted.resolve();
      await nestedGate.promise;
      if (signal?.aborted === true) {
        throw Object.assign(new Error('Aborted'), { name: 'AbortError' });
      }
      return originalOpenInside(inside, outer, itemPath, signal);
    };

    const restoring = made.tool.show(made.page, tab);
    await nestedStarted.promise;
    assert.ok(realArchives.within(outerTarGz) !== undefined);
    made.tool.closed(made.page, tab);
    assert.strictEqual(aborted, true);
    nestedGate.resolve();
    await restoring;
    await made.settled();

    assert.strictEqual(realArchives.within(outerTarGz), undefined);
    assert.deepStrictEqual(workLeft(), []);
    assert.deepStrictEqual(made.state.get('sides') ?? {}, {});

    const secondArchives = new Archives(
      readerOf(entries).reader,
      'linux',
      workFolder,
    );
    const stopState = new FakeStore();
    await stopState.update('sides', {
      '1': { left: workRoot, right: path.join(outerTarGz, 'sub') },
    });
    const stopCase = commander(
      { [workRoot]: [file('outer.tar.gz')] },
      [],
      undefined,
      stopState,
      'linux',
      secondArchives,
    );
    const secondOpen = secondArchives.open.bind(secondArchives);
    const stopOpen = gateOpen(secondArchives, outerTarGz, secondOpen);
    const showingStop = stopCase.tool.show(stopCase.page, tab);
    await stopOpen.started;
    await stopCase.send({ type: 'stopReading', tab: '1', side: 'right' });
    stopOpen.release();
    await showingStop;
    await stopCase.settled();

    assert.strictEqual(secondArchives.within(outerTarGz), undefined);
    assert.deepStrictEqual(workLeft(), []);

    await stopCase.send({
      type: 'goTo',
      tab: '1',
      side: 'right',
      folder: workRoot,
      to: path.join(outerTarGz, 'missing'),
    });
    await stopCase.settled();
    assert.strictEqual(secondArchives.within(outerTarGz), undefined);
    assert.deepStrictEqual(workLeft(), []);
  });

  test('stale list does not abort a newer openFor, and disk navigation, flat, and search abort in-flight openFor', async () => {
    const slowListGate = Promise.withResolvers<readonly []>();
    const made = commander({
      [root]: [file('a.zip'), file('b.zip'), folder('sub')],
      [at('a.zip', 'docs')]: slowListGate.promise,
      [at('sub')]: [],
    });
    made.archived.set(at('a.zip'), [...zipped]);
    made.archived.set(at('b.zip'), [...zipped]);
    await made.tool.show(made.page, tab);

    let bAborted = false;
    let aOpened = false;
    const bStarted = Promise.withResolvers<void>();
    const bGate = Promise.withResolvers<void>();
    const originalOpen = made.archives.open.bind(made.archives);
    made.archives.open = async (openingFile, signal) => {
      if (openingFile === at('a.zip')) {
        aOpened = true;
      }
      if (openingFile === at('b.zip')) {
        signal?.addEventListener('abort', () => {
          bAborted = true;
        });
        bStarted.resolve();
        await bGate.promise;
      }
      return originalOpen(openingFile, signal);
    };

    const staleGoTo = made.send({
      type: 'goTo',
      tab: '1',
      side: 'right',
      folder: root,
      to: at('a.zip', 'docs'),
    });
    await waitFor(
      () => made.listings.has(at('a.zip', 'docs')),
      'stale list to suspend in files.list',
    );
    const newerEnter = made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'b.zip',
    });
    await bStarted.promise;

    slowListGate.reject(Object.assign(new Error('ENOENT'), { code: 'ENOENT' }));
    await staleGoTo;
    assert.strictEqual(bAborted, false);
    assert.strictEqual(aOpened, false);
    bGate.resolve();
    await newerEnter;
    assert.strictEqual(made.page.of('listing').at(-1)?.folder, at('b.zip'));

    await made.send({ type: 'open', tab: '1', side: 'right', name: '..' });
    const diskOpen = gateOpen(made.archives, at('a.zip'), originalOpen, {
      kind: 'refused',
      reason: 'broken archive',
    });
    const enteringA = made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });
    await diskOpen.started;
    await made.send({ type: 'open', tab: '1', side: 'right', name: 'sub' });
    assert.strictEqual(diskOpen.aborted(), true);
    diskOpen.release();
    await enteringA;
    assert.deepStrictEqual(made.notices, []);

    await made.send({ type: 'open', tab: '1', side: 'right', name: '..' });
    const flatOpen = gateOpen(made.archives, at('a.zip'), originalOpen);
    const enteringBeforeFlat = made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });
    await flatOpen.started;
    await made.send({ type: 'flat', tab: '1', side: 'right', flat: true });
    assert.strictEqual(flatOpen.aborted(), true);
    flatOpen.release();
    await enteringBeforeFlat;

    await made.send({ type: 'flat', tab: '1', side: 'right', flat: false });
    const searchOpen = gateOpen(made.archives, at('a.zip'), originalOpen);
    const enteringBeforeSearch = made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });
    await searchOpen.started;
    await made.send({
      type: 'search',
      tab: '1',
      side: 'right',
      folder: root,
      search: {
        names: { query: 'a', options: plainSearch },
        kind: 'all',
        subfolders: true,
        includeHidden: false,
        includeOnline: false,
      },
    });
    assert.strictEqual(searchOpen.aborted(), true);
    searchOpen.release();
    await enteringBeforeSearch;
  });

  test('openOnSide does not yank a target pane that navigated away, and refresh/freeSpace bail cleanly after close or navigation', async () => {
    const made = commander({
      [root]: [file('a.zip'), file('plain.txt'), folder('sub')],
      [at('sub')]: [],
    });
    made.archived.set(at('a.zip'), [...zipped]);
    made.spaces.set(root, { free: 100, total: 200 });
    made.spaces.set(at('sub'), { free: 50, total: 200 });
    const spaceGate = Promise.withResolvers<void>();
    made.freeSpaceHeld.until = spaceGate.promise;
    await made.tool.show(made.page, tab);

    const originalOpen = made.archives.open.bind(made.archives);
    const archiveOpen = gateOpen(made.archives, at('a.zip'), originalOpen);
    const openingOnRight = made.send({
      type: 'openOnSide',
      tab: '1',
      from: 'left',
      side: 'right',
      name: 'a.zip',
    });
    await archiveOpen.started;
    await made.send({ type: 'open', tab: '1', side: 'right', name: 'sub' });
    assert.strictEqual(archiveOpen.aborted(), true);
    archiveOpen.release();
    await openingOnRight;
    await made.settled();

    assert.strictEqual(
      made.page
        .of('listing')
        .filter((each) => each.side === 'right')
        .at(-1)?.folder,
      at('sub'),
    );
    assert.ok(
      made.releasedArchives.some(
        (each) =>
          each.candidates.includes(at('a.zip')) &&
          !each.kept.includes(at('a.zip')),
      ),
    );

    const plainOpen = gateOpen(made.archives, at('plain.txt'), originalOpen, {
      kind: 'refused',
      reason: 'not an archive',
      noArchive: true,
    });
    const openingPlainOnRight = made.send({
      type: 'openOnSide',
      tab: '1',
      from: 'left',
      side: 'right',
      name: 'plain.txt',
    });
    await plainOpen.started;
    await made.send({ type: 'open', tab: '1', side: 'right', name: '..' });
    await made.send({ type: 'open', tab: '1', side: 'right', name: 'sub' });
    assert.strictEqual(plainOpen.aborted(), true);
    plainOpen.release();
    await openingPlainOnRight;
    assert.strictEqual(
      made.page
        .of('listing')
        .filter((each) => each.side === 'right')
        .at(-1)?.folder,
      at('sub'),
    );

    spaceGate.resolve();
    await made.settled();
    const rightFreeSpaces = made.page
      .of('freeSpace')
      .filter((each) => each.side === 'right');
    assert.ok(rightFreeSpaces.every((each) => each.folder === at('sub')));

    const refreshOpen = gateOpen(made.archives, at('a.zip'), originalOpen);
    const enteringLeft = made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'left',
      name: 'a.zip',
    });
    await refreshOpen.started;
    const refreshing = made.change(root);
    made.tool.closed(made.page, tab);
    const listingsAfterClose = made.listings.get(root) ?? 0;
    refreshOpen.release();
    await Promise.all([enteringLeft, refreshing]);
    await made.settled();
    assert.strictEqual(made.listings.get(root) ?? 0, listingsAfterClose);
  });
});
