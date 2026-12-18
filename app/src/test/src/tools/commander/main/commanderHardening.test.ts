import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { ArchiveChanges } from '../../../../../tools/commander/main/archiveChanges';
import { ArchiveTree } from '../../../../../tools/commander/main/archiveTree';
import { ArchiveUpdateAsks } from '../../../../../tools/commander/main/archiveUpdateAsks';
import { exifToolMetadata } from '../../../../../tools/commander/main/exifToolMetadata';
import {
  lockedAgain,
  replaceTarget,
} from '../../../../../tools/commander/main/transferFiles';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { waitFor } from '../../../../helpers/fixtures';
import { archiveItem } from './fakeArchives';
import { commander, tab } from './commanderFixtures';
import { CommanderPage } from './fakePage';
import { at, file, folder, root } from './entryFixtures';

const second = { id: '2', tool: 'commander' } as const;

suite('Commander hardening regressions', () => {
  let work: string;

  beforeEach(() => {
    work = tempFolder('commander-hardening');
  });

  afterEach(() => removeFolder(work));

  test('migrates transfer progress and clash prompts when the originating window hides or closes, clearing the old window', async () => {
    const { tool, page, send, transfers } = commander({
      [root]: [file('a.txt'), folder('target')],
      [at('target')]: [],
    });
    const other = new CommanderPage();
    await tool.show(page, tab);
    await tool.show(other, second);
    await send({ type: 'open', tab: '1', side: 'left', name: 'target' });
    await send({
      type: 'transfer',
      tab: '1',
      side: 'right',
      names: ['a.txt'],
      target: at('target'),
      move: false,
    });
    transfers[0]?.listener.event({
      type: 'clash',
      clash: {
        name: 'a.txt',
        source: { size: 1, modified: 2 },
        target: { size: 3, modified: 4 },
        keptAs: 'a (2).txt',
      },
    });
    assert.ok(page.of('transfer').at(-1)?.view?.clash !== undefined);

    tool.hide(page);
    assert.strictEqual(page.of('transfer').at(-1)?.view, undefined);
    assert.ok(other.of('transfer').at(-1)?.view?.clash !== undefined);
  });

  test('refuses duplicate basenames in archive transferOut without starting an extraction', async () => {
    const made = commander({
      [root]: [file('twins.zip'), folder('target')],
      [at('target')]: [],
    });
    made.archived.set(at('twins.zip'), [
      archiveItem('one/same.txt'),
      archiveItem('two/same.txt'),
    ]);
    const { tool, page, send, notices, transfers } = made;
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'left', name: 'target' });
    await send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'twins.zip',
    });
    await send({ type: 'flat', tab: '1', side: 'right', flat: true });
    await waitFor(
      () => page.of('flatFiles').at(-1)?.progress.reading === false,
      'flat archive listing',
    );

    await send({
      type: 'transfer',
      tab: '1',
      side: 'right',
      names: [path.join('one', 'same.txt'), path.join('two', 'same.txt')],
      target: at('target'),
      move: false,
    });
    assert.strictEqual(transfers.length, 0);
    assert.strictEqual(
      notices.some(
        (notice) =>
          plainOf(notice.message) ===
          plainOf(strings.commander.namesAlike('same.txt')),
      ),
      true,
    );
  });

  test('lockedAgain skips ino === 0n and replaceTarget handles symlink replacing regular file on Windows', async () => {
    const target = path.join(work, 'target.txt');
    fs.writeFileSync(target, 'new content');
    fs.chmodSync(target, 0o644);
    const before = fs.lstatSync(target, { bigint: true });
    await lockedAgain(target, { ...before, ino: 0n, mode: BigInt(0o444) });
    assert.notStrictEqual(fs.statSync(target).mode & 0o200, 0);

    if (process.platform === 'win32') {
      const linkTarget = path.join(work, 'dest-dir');
      fs.mkdirSync(linkTarget);
      const junction = path.join(work, 'link-dir');
      fs.symlinkSync(linkTarget, junction, 'junction');
      let calls = 0;
      await replaceTarget(junction, target, async (from, to) => {
        calls++;
        if (calls === 1) {
          throw Object.assign(new Error('EPERM'), { code: 'EPERM' });
        }
        await fs.promises.rename(from, to);
      });
      assert.strictEqual(fs.lstatSync(target).isSymbolicLink(), true);

      const realDir = path.join(work, 'real-dir');
      fs.mkdirSync(realDir);
      const keep = path.join(realDir, 'keep.txt');
      fs.writeFileSync(keep, 'stay');
      const junction2 = path.join(work, 'link-dir-2');
      fs.symlinkSync(linkTarget, junction2, 'junction');
      await assert.rejects(
        replaceTarget(junction2, realDir, () =>
          Promise.reject(Object.assign(new Error('EPERM'), { code: 'EPERM' })),
        ),
        { code: 'EPERM' },
      );
      assert.strictEqual(fs.lstatSync(realDir).isDirectory(), true);
      assert.strictEqual(fs.readFileSync(keep, 'utf8'), 'stay');
    }
  });

  test('ArchiveUpdateAsks preserves pending archive update prompts across single-window reload and cancels them on quit', async () => {
    const first = new CommanderPage();
    const reloaded = new CommanderPage();
    const shown = new Map<CommanderPage, { readonly tab: string }>([
      [first, { tab: '1' }],
    ]);
    let focused: CommanderPage | undefined = first;
    const live: CommanderPage[] = [first];
    const asks = new ArchiveUpdateAsks({ shown }, () => ({
      page: () => focused,
      pages: () => live,
    }));

    const pending = asks.ask('note.txt', 'pack.zip');
    assert.strictEqual(first.of('askUpdate').length, 1);

    first.disposed = true;
    shown.delete(first);
    focused = undefined;
    live.length = 0;
    asks.onPageHidden(first);

    shown.set(reloaded, { tab: '1' });
    focused = reloaded;
    live.push(reloaded);
    asks.askNext();
    assert.strictEqual(reloaded.of('askUpdate').length, 1);
    const askId = reloaded.of('askUpdate')[0]?.ask;
    assert.ok(askId !== undefined);
    asks.answer(reloaded, askId, true);
    assert.strictEqual(await pending, true);

    const queuedOnQuit = asks.ask('other.txt', 'pack.zip');
    asks.quit();
    assert.strictEqual(await queuedOnQuit, false);
  });

  test('exifToolMetadata stages source files whose path contains %%, %c, or %C format tokens', async () => {
    for (const token of ['100%%ok.jpg', 'img%c1.jpg', 'img%C1.jpg']) {
      const source = path.join(work, token);
      const target = path.join(work, `out-${token.replaceAll('%', '_')}`);
      fs.writeFileSync(source, Buffer.from('source-bytes'));
      fs.writeFileSync(target, Buffer.from('target-bytes'));
      const seenArgs: string[][] = [];
      const metadata = exifToolMetadata({
        run: async (args) => {
          seenArgs.push([...args]);
          return { output: '1 image files updated', errors: '' };
        },
        dispose: () => Promise.resolve(),
      });
      assert.ok(metadata.copyMetadata !== undefined);
      await metadata.copyMetadata(source, target, { width: 100, height: 100 });
      assert.strictEqual(seenArgs.length, 1);
      const firstArgs = seenArgs[0];
      assert.ok(firstArgs !== undefined);
      const tagsIndex = firstArgs.indexOf('-TagsFromFile');
      assert.notStrictEqual(tagsIndex, -1);
      const passedSource = firstArgs[tagsIndex + 1];
      assert.ok(passedSource !== undefined);
      assert.notStrictEqual(passedSource, source);
      assert.strictEqual(passedSource.includes('%'), false);
    }
  });

  test('does not navigate back to stale denied folder if user navigated away during elevation', async () => {
    const denied = at('restricted');
    const safe = at('safe');
    let finishElevate: (() => void) | undefined;
    const made = commander(
      {
        [root]: [folder('restricted'), folder('safe')],
        [denied]: Object.assign(new Error('denied'), { code: 'EACCES' }),
        [safe]: [],
      },
      [],
      async () => {
        await new Promise<void>((resolve) => {
          finishElevate = resolve;
        });
        return {
          list: () => Promise.resolve([]),
          drives: () => Promise.resolve([]),
          watch: () => () => undefined,
          close: () => undefined,
          closed: new Promise<void>(() => undefined),
        };
      },
    );
    const { tool, page, send } = made;
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'right', name: 'restricted' });
    const elevating = send({ type: 'elevate', tab: '1', side: 'right' });
    await waitFor(
      () => finishElevate !== undefined,
      'elevation prompt entered',
    );
    await send({ type: 'open', tab: '1', side: 'right', name: 'safe' });
    finishElevate?.();
    await elevating;
    assert.strictEqual(page.of('listing').at(-1)?.folder, safe);
  });

  test('refuses drawCanvas, openHttp, and openPaint on elevated panes', async () => {
    const elevatedDir = at('admin');
    const made = commander(
      {
        [root]: [folder('admin')],
        [elevatedDir]: Object.assign(new Error('denied'), { code: 'EACCES' }),
      },
      [],
      async () => ({
        list: () =>
          Promise.resolve([
            file('board.canvas'),
            file('req.http'),
            file('pic.png'),
          ]),
        drives: () => Promise.resolve([]),
        watch: () => () => undefined,
        close: () => undefined,
        closed: new Promise<void>(() => undefined),
      }),
    );
    const { tool, page, send, notices, tabsOpened } = made;
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'right', name: 'admin' });
    await send({ type: 'elevate', tab: '1', side: 'right' });
    notices.length = 0;
    tabsOpened.length = 0;

    await send({
      type: 'drawCanvas',
      tab: '1',
      side: 'right',
      folder: elevatedDir,
      name: 'board.canvas',
    });
    await send({
      type: 'openHttp',
      tab: '1',
      side: 'right',
      folder: elevatedDir,
      name: 'req.http',
    });
    await send({
      type: 'openPaint',
      tab: '1',
      side: 'right',
      folder: elevatedDir,
      name: 'pic.png',
    });
    assert.deepStrictEqual(tabsOpened, []);
    assert.strictEqual(notices.length, 3);
  });

  test('archiveChanges.addFolder enforces encrypted archive password check and newFileInArchive ignores existing folders', async () => {
    const zipFile = path.join(work, 'locked.zip');
    fs.writeFileSync(zipFile, 'stub');
    const changes = new ArchiveChanges(
      {
        platform: process.platform,
        workFolder: () => fs.promises.mkdtemp(path.join(work, 'stage-')),
        reader: {
          list: () => Promise.resolve({ kind: 'listed', items: [] }),
          extract: () => Promise.resolve(undefined),
          pack: () => Promise.resolve({ kind: 'packed' }),
          test: () => Promise.resolve({ kind: 'packed' }),
          add: () => Promise.resolve({ kind: 'packed' }),
          remove: () => Promise.resolve({ kind: 'packed' }),
          rename: () => Promise.resolve({ kind: 'packed' }),
        },
      },
      {
        passwordOf: () => ({}),
      },
    );
    const result = await changes.addFolder(
      {
        file: zipFile,
        source: zipFile,
        version: 'v1',
        tree: new ArchiveTree(
          [{ ...archiveItem('secret.txt'), encrypted: true }],
          process.platform,
        ),
      },
      [],
      'newdir',
    );
    assert.strictEqual(result.kind, 'refused');
    assert.strictEqual(
      plainOf(result.reason),
      plainOf(strings.commander.noPasswordGiven),
    );

    const made = commander({ [root]: [file('a.zip')] });
    made.archived.set(at('a.zip'), [archiveItem('docs/readme.md')]);
    made.copies.folder = path.join(work, 'copies');
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'a.zip',
    });
    await made.send({
      type: 'newFile',
      tab: '1',
      side: 'right',
      name: 'docs',
    });
    assert.deepStrictEqual(made.edited, []);
    assert.deepStrictEqual(made.extracted, []);
  });
});
