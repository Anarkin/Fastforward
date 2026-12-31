import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import type { ElevatedFileSystem } from '../../../../../tools/commander/main/elevated';
import { strings } from '../../../../../lib/shared/strings';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import {
  type Listed,
  commander,
  plansOf,
  tab,
  forged,
} from './commanderFixtures';
import { root, at, folder, file } from './entryFixtures';

suite('Commander tool', () => {
  test('copies or moves the items asked for into the folder of the other side, only when every one is listed in the folder named, never its parent, and the other side still shows the folder named as the target', async () => {
    const { tool, page, send, transfers } = commander({
      [root]: [file('a.txt'), folder('dir'), folder('target')],
      [at('target')]: [],
    });
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'left', name: 'target' });
    const transfer = (names: string[], move: boolean, target = at('target')) =>
      send({ type: 'transfer', tab: '1', side: 'right', names, target, move });

    await transfer(['a.txt', 'dir'], false);
    await transfer(['a.txt'], true);
    await transfer(['a.txt', '..'], false);
    await transfer(['gone.txt'], false);
    await transfer([], false);
    await transfer(['a.txt'], false, root);
    await send(
      forged(
        JSON.stringify({
          type: 'transfer',
          tab: '1',
          side: 'right',
          folder: root,
          names: ['a.txt'],
          target: at('target'),
          move: 'yes',
        }),
      ),
    );

    assert.deepStrictEqual(plansOf(transfers), [
      { sources: [at('a.txt'), at('dir')], target: at('target'), move: false },
      { sources: [at('a.txt')], target: at('target'), move: true },
    ]);
  });
  test('copies items into the folder they are in, as anywhere else, each asked about as an item there already, and says the items are in the folder already rather than moving them onto themselves, that a folder cannot go into itself or a folder in it, and that nothing is copied or moved yet in a folder read as administrator', async () => {
    const helper: ElevatedFileSystem = {
      list: () => Promise.resolve([file('secret.txt')]),
      drives: () => Promise.resolve([]),
      watch: () => () => {},
      closed: new Promise(() => {}),
      close: () => {},
    };
    const { tool, page, send, notices, transfers } = commander(
      {
        [root]: [file('a.txt'), folder('dir'), folder('Config.Msi')],
        [at('dir')]: [folder('inner')],
        [at('dir', 'inner')]: [],
        [at('Config.Msi')]: Object.assign(new Error('denied'), {
          code: 'EPERM',
        }),
      },
      [],
      () => Promise.resolve(helper),
    );
    await tool.show(page, tab);
    const transfer = (names: string[], target: string) =>
      send({
        type: 'transfer',
        tab: '1',
        side: 'right',
        names,
        target,
        move: true,
      });

    await transfer(['a.txt'], root);
    await send({
      type: 'transfer',
      tab: '1',
      side: 'left',
      names: ['a.txt'],
      target: root,
      move: false,
    });
    await send({ type: 'open', tab: '1', side: 'left', name: 'dir' });
    await send({ type: 'open', tab: '1', side: 'left', name: 'inner' });
    await transfer(['a.txt', 'dir'], at('dir', 'inner'));
    await send({ type: 'open', tab: '1', side: 'left', name: '..' });
    await transfer(['dir'], at('dir'));
    await send({ type: 'open', tab: '1', side: 'left', name: '..' });
    await send({ type: 'open', tab: '1', side: 'left', name: 'Config.Msi' });
    await send({ type: 'elevate', tab: '1', side: 'left' });
    await transfer(['a.txt'], at('Config.Msi'));
    await send({
      type: 'transfer',
      tab: '1',
      side: 'left',
      names: ['secret.txt'],
      target: root,
      move: false,
    });

    assert.deepStrictEqual(plansOf(transfers), [
      { sources: [at('a.txt')], target: root, move: false },
    ]);
    assert.deepStrictEqual(notices, [
      { level: 'error', message: strings.commander.alreadyIn(root) },
      { level: 'error', message: strings.commander.intoItself(at('dir')) },
      { level: 'error', message: strings.commander.intoItself(at('dir')) },
      { level: 'error', message: strings.commander.transferAsAdministrator },
      { level: 'error', message: strings.commander.transferAsAdministrator },
    ]);
  });
  test('has the shell ask before quitting while a copy runs, saying quitting stops it, and no longer once it is done', async () => {
    const { tool, page, send, transfers } = commander({
      [root]: [file('a.txt'), folder('target')],
      [at('target')]: [],
    });
    await tool.show(page, tab);
    assert.strictEqual(tool.quitNote(), undefined);
    await send({ type: 'open', tab: '1', side: 'left', name: 'target' });
    await send({
      type: 'transfer',
      tab: '1',
      side: 'right',
      names: ['a.txt'],
      target: at('target'),
      move: false,
    });
    await send({ type: 'hideTransfer', transfer: 1 });

    assert.strictEqual(tool.quitNote(), strings.commander.quitStopsTransfers);
    transfers[0].listener.event({ type: 'done', stopped: false });
    await waitFor(() => tool.quitNote() === undefined, 'the copy to end');
  });
  test('shows the page the transfer to show, a single item by its whole path, and what it asks, sends on what the page answers to it, and lists the side showing its target again once it is done', async () => {
    const { tool, page, send, transfers } = commander({
      [root]: [file('a.txt'), folder('target')],
      [at('target')]: [],
    });
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'left', name: 'target' });
    await send({
      type: 'transfer',
      tab: '1',
      side: 'right',
      names: ['a.txt'],
      target: at('target'),
      move: false,
    });
    const shown = () => page.of('transfer').at(-1)?.view;
    assert.deepStrictEqual(shown(), {
      id: 1,
      move: false,
      items: 1,
      name: at('a.txt'),
      target: at('target'),
      stopping: false,
    });

    const clash = {
      name: 'a.txt',
      source: { size: 1, modified: 2 },
      target: { size: 3, modified: 4 },
      keptAs: 'a (2).txt',
    };
    transfers[0].listener.event({ type: 'clash', clash });
    assert.deepStrictEqual(shown()?.clash, { ...clash, asked: 1 });
    await send({
      type: 'answerClash',
      transfer: 1,
      asked: 1,
      answer: 'overwrite',
      all: false,
    });
    await send({ type: 'hideTransfer', transfer: 1 });
    assert.strictEqual(shown(), undefined);
    tool.ready(page);
    assert.strictEqual(page.of('transfer').at(-1)?.view, undefined);
    await send({ type: 'stopTransfer', transfer: 1 });
    assert.deepStrictEqual(transfers[0].commands.slice(1), [
      { type: 'answer', reply: { answer: 'overwrite', all: false } },
      { type: 'stop' },
    ]);

    const listings = page.listings().length;
    transfers[0].listener.event({ type: 'done', stopped: true });
    await waitFor(
      () => page.listings().length > listings,
      'the target to be listed again',
    );
    assert.deepStrictEqual(page.listings().slice(listings), [
      `left ${at('target')} ↑: `,
    ]);
  });
  test('copies the item named under the name given into the folder of the other side, the folder it is in too, selecting the copy there once done, taking only one name of an item listed and the folder the other side shows', async () => {
    const { tool, page, send, transfers, notices } = commander({
      [root]: [file('a.txt'), folder('dir'), folder('target')],
      [at('target')]: [file('b.txt')],
    });
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'left', name: 'target' });
    const copyAs = (name: string, to: string, target = at('target')) =>
      send({
        type: 'copyAs',
        tab: '1',
        side: 'right',
        folder: root,
        name,
        target,
        to,
      });

    await copyAs('a.txt', 'b copy.txt');
    await copyAs('dir', 'dir 2');
    await copyAs('a.txt', path.join('x', 'y.txt'));
    await copyAs('a.txt', '');
    await copyAs('gone.txt', 'c.txt');
    await copyAs('..', 'c.txt');
    await copyAs('a.txt', 'c.txt', root);
    await send({ type: 'open', tab: '1', side: 'left', name: '..' });
    await copyAs('a.txt', 'a (2).txt', root);

    assert.deepStrictEqual(plansOf(transfers), [
      {
        sources: [at('a.txt')],
        target: at('target'),
        move: false,
        as: 'b copy.txt',
      },
      { sources: [at('dir')], target: at('target'), move: false, as: 'dir 2' },
      { sources: [at('a.txt')], target: root, move: false, as: 'a (2).txt' },
    ]);
    assert.deepStrictEqual(notices, []);

    const listings = page.listings().length;
    transfers[2]?.listener.event({ type: 'done', stopped: false });
    await waitFor(
      () => page.listings().length >= listings + 2,
      'both sides to be listed again',
    );
    assert.ok(
      page
        .listings()
        .slice(listings)
        .every((listing) => listing.endsWith('[a (2).txt]')),
      page.listings().slice(listings).join('\n'),
    );
  });

  test('copies or moves the files dropped on a side into its folder, the folder they were dropped on or its parent, only while the side shows the folder named and every file is a whole path, copying them into the folder they are in as anywhere else and refusing to move them there', async () => {
    const { tool, page, send, transfers, notices } = commander({
      [root]: [file('a.txt'), folder('target')],
      [at('target')]: [folder('inner'), file('b.txt')],
      [at('target', 'inner')]: [],
    });
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'right', name: 'target' });
    const elsewhere = path.join(root, 'elsewhere');
    const files = [path.join(elsewhere, 'x.txt'), path.join(elsewhere, 'y')];
    const drop = (message: object, dropped: unknown = files) =>
      tool.dropped(page, dropped, {
        type: 'drop',
        tab: '1',
        side: 'right',
        folder: at('target'),
        move: false,
        ...message,
      });

    await drop({});
    await drop({ into: 'inner', move: true });
    await drop({ into: '..' });
    await drop({ into: 'b.txt' });
    await drop({ into: 'gone' });
    await drop({ folder: root });
    await drop({}, ['relative.txt']);
    await drop({}, [`${root}bad\0dir${path.sep}x.txt`]);
    if (process.platform === 'win32') {
      await drop({}, ['\\\\.\\C:\\x.txt']);
      await drop({}, ['\\\\?\\C:\\x.txt']);
      await drop({}, ['\\Windows\\x.txt']);
      await drop({}, ['C:x.txt']);
    } else {
      await drop({}, ['//attacker.example/share/x.txt']);
    }
    await drop({}, []);
    await drop({}, [7]);
    await drop({}, 'x.txt');
    await drop({ move: 'yes' });
    await tool.dropped(page, files, { type: 'other' });
    await drop({}, [at('target', 'b.txt')]);
    await drop({ move: true }, [at('target', 'b.txt')]);
    await drop({}, [path.parse(root).root]);
    await drop({ move: true }, [path.parse(root).root]);
    if (process.platform === 'win32') {
      await drop({}, ['E:\\']);
      await drop({ move: true }, ['E:\\']);
      await drop({}, ['\\\\server\\share']);
      await drop({}, ['\\\\server\\share\\']);
    }
    await drop({}, [path.join(root, 'elsewhere', 'nested') + `${path.sep}..`]);
    await drop({}, [path.join(root, 'elsewhere') + `${path.sep}.`]);

    assert.deepStrictEqual(plansOf(transfers), [
      { sources: files, target: at('target'), move: false },
      { sources: files, target: at('target', 'inner'), move: true },
      { sources: files, target: root, move: false },
      { sources: [at('target', 'b.txt')], target: at('target'), move: false },
    ]);
    assert.deepStrictEqual(notices, [
      { level: 'error', message: strings.commander.alreadyIn(at('target')) },
    ]);
  });
  test('pastes the files on the clipboard into the folder named as a copy of them, into the folder they are in too, refusing a folder into itself, and saying when the clipboard holds no files', async () => {
    const { tool, page, send, clipboard, transfers, notices } = commander({
      [root]: [file('a.txt'), folder('dir')],
      [at('dir')]: [],
    });
    await tool.show(page, tab);
    const paste = () => send({ type: 'paste', tab: '1', side: 'right' });

    await paste();
    clipboard.files = [at('a.txt')];
    await paste();
    clipboard.files = [at('dir')];
    await send({ type: 'open', tab: '1', side: 'right', name: 'dir' });
    await paste();
    clipboard.files = [at('a.txt'), path.join(root, 'elsewhere', 'b.txt')];
    await paste();

    assert.deepStrictEqual(plansOf(transfers), [
      { sources: [at('a.txt')], target: root, move: false },
      {
        sources: [at('a.txt'), path.join(root, 'elsewhere', 'b.txt')],
        target: at('dir'),
        move: false,
      },
    ]);
    assert.deepStrictEqual(notices, [
      { level: 'info', message: strings.commander.nothingToPaste },
      { level: 'error', message: strings.commander.intoItself(at('dir')) },
    ]);
  });

  test('drops disallowed clipboard paths when pasting, including unopened network shares, device paths, filesystem roots and invalid names', async () => {
    const { tool, page, send, clipboard, transfers, notices } = commander(
      {
        [root]: [file('a.txt')],
      },
      [],
      undefined,
      undefined,
      process.platform,
    );
    await tool.show(page, tab);
    const fsRoot = path.parse(root).root;
    clipboard.files = [
      fsRoot,
      '\\\\evil.invalid\\share\\secret.txt',
      '\\\\?\\C:\\Windows\\win.ini',
      '//evil.invalid/share/secret.txt',
      path.join(root, 'nul'),
      'relative/path.txt',
    ];

    await send({ type: 'paste', tab: '1', side: 'right' });

    if (process.platform === 'win32') {
      assert.deepStrictEqual(plansOf(transfers), []);
      assert.deepStrictEqual(notices, [
        { level: 'info', message: strings.commander.nothingToPaste },
      ]);
    } else {
      assert.deepStrictEqual(plansOf(transfers), [
        { sources: [path.join(root, 'nul')], target: root, move: false },
      ]);
    }
  });

  test('ends every copy and move on quitting', async () => {
    const { tool, page, send, transfers } = commander({
      [root]: [file('a.txt'), folder('target')],
      [at('target')]: [],
    });
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'left', name: 'target' });
    await send({
      type: 'transfer',
      tab: '1',
      side: 'right',
      names: ['a.txt'],
      target: at('target'),
      move: false,
    });

    tool.quit();

    assert.deepStrictEqual(
      transfers.map((each) => each.disposed),
      [true],
    );
  });

  test('deletes, drops, pastes and copies as nothing in a folder read as administrator, saying so, as no change runs through the helper yet', async () => {
    const helper: ElevatedFileSystem = {
      list: () => Promise.resolve([file('secret.txt')]),
      drives: () => Promise.resolve([]),
      watch: () => () => {},
      closed: new Promise(() => {}),
      close: () => {},
    };
    const made = commander(
      {
        [root]: [file('a.txt'), folder('Config.Msi')],
        [at('Config.Msi')]: Object.assign(new Error('denied'), {
          code: 'EPERM',
        }),
      },
      [],
      () => Promise.resolve(helper),
    );
    const { tool, page, send, notices, transfers, trashed, removed } = made;
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'left', name: 'Config.Msi' });
    await send({ type: 'elevate', tab: '1', side: 'left' });
    const elevated = {
      tab: '1',
      side: 'left',
      folder: at('Config.Msi'),
    } as const;
    notices.length = 0;

    for (const permanently of [false, true]) {
      await send({
        ...elevated,
        type: 'delete',
        names: ['secret.txt'],
        permanently,
      });
    }
    await tool.dropped(page, [path.join(root, 'elsewhere', 'x.txt')], {
      ...elevated,
      type: 'drop',
      move: false,
    });
    made.clipboard.files = [at('a.txt')];
    await send({ ...elevated, type: 'paste' });
    await send({
      ...elevated,
      type: 'copyAs',
      name: 'secret.txt',
      target: root,
      to: 'copied.txt',
    });
    await send({
      type: 'copyAs',
      tab: '1',
      side: 'right',
      folder: root,
      name: 'a.txt',
      target: at('Config.Msi'),
      to: 'copied.txt',
    });

    assert.deepStrictEqual(plansOf(transfers), []);
    assert.deepStrictEqual([trashed, removed], [[], []]);
    assert.deepStrictEqual(notices, [
      { level: 'error', message: strings.commander.deleteAsAdministrator },
      { level: 'error', message: strings.commander.deleteAsAdministrator },
      { level: 'error', message: strings.commander.transferAsAdministrator },
      { level: 'error', message: strings.commander.transferAsAdministrator },
      { level: 'error', message: strings.commander.transferAsAdministrator },
      { level: 'error', message: strings.commander.transferAsAdministrator },
    ]);
  });

  test('prunes nested moved files from disk Search View and refreshes subfolder drops in Flat View', async () => {
    const work = tempFolder('transfer-search-flat');
    try {
      const sub = path.join(work, 'sub');
      const other = path.join(work, 'other');
      fs.mkdirSync(sub, { recursive: true });
      fs.mkdirSync(other, { recursive: true });
      const nestedFile = path.join(sub, 'b.txt');
      const topFile = path.join(work, 'a.txt');
      fs.writeFileSync(nestedFile, 'b');
      fs.writeFileSync(topFile, 'a');

      const made = commander({
        [root]: [],
        [work]: [file('a.txt'), folder('sub'), folder('other')],
        [sub]: [file('b.txt')],
        [other]: [],
      });
      await made.tool.show(made.page, tab);
      await made.send({
        type: 'goTo',
        tab: '1',
        side: 'left',
        folder: root,
        to: work,
      });
      await made.send({
        type: 'goTo',
        tab: '1',
        side: 'right',
        folder: root,
        to: other,
      });
      await made.send({
        type: 'search',
        tab: '1',
        side: 'left',
        folder: work,
        search: {
          names: {
            query: '.txt',
            options: { caseSensitive: false, wholeWord: false, regex: false },
          },
          kind: 'all',
          subfolders: true,
          includeHidden: false,
          includeOnline: false,
        },
      });
      await waitFor(
        () =>
          made.page
            .of('searchFiles')
            .some((m) => m.side === 'left' && !m.progress.reading),
        'search to finish',
      );
      await made.tool.dropped(made.page, [nestedFile], {
        type: 'drop',
        tab: '1',
        side: 'right',
        folder: other,
        move: true,
      });
      assert.strictEqual(made.transfers.length, 1);
      fs.unlinkSync(nestedFile);
      const beforeSearchFiles = made.page.of('searchFiles').length;
      made.transfers[0]?.listener.event({ type: 'done', stopped: false });
      await waitFor(
        () => made.page.of('searchFiles').length > beforeSearchFiles,
        'nested moved file to be removed from search results',
      );
      const update = made.page.of('searchFiles').at(-1);
      assert.ok(update !== undefined);
      assert.deepStrictEqual(
        update.folders.find((f) => f.under === `sub${path.sep}`)?.entries,
        [],
      );

      const flatSub = path.join(work, 'sub');
      const movedOut = path.join(flatSub, 'c.txt');
      const droppedSource = path.join(other, 'd.txt');
      fs.writeFileSync(movedOut, 'c');
      fs.writeFileSync(droppedSource, 'd');
      const flatListed: Record<string, Listed> = {
        [root]: [],
        [work]: [file('a.txt'), folder('sub'), folder('other')],
        [flatSub]: [file('c.txt')],
        [other]: [file('d.txt')],
      };
      const flatMade = commander(flatListed);
      await flatMade.tool.show(flatMade.page, tab);
      await flatMade.send({
        type: 'goTo',
        tab: '1',
        side: 'left',
        folder: root,
        to: work,
      });
      await flatMade.send({
        type: 'goTo',
        tab: '1',
        side: 'right',
        folder: root,
        to: flatSub,
      });
      await flatMade.send({ type: 'flat', tab: '1', side: 'left', flat: true });
      await waitFor(
        () =>
          flatMade.page
            .of('flatFiles')
            .some((m) => m.side === 'left' && !m.progress.reading),
        'flat view to finish',
      );

      const beforeDrop = flatMade.page.of('flatFiles').length;
      await flatMade.tool.dropped(flatMade.page, [droppedSource], {
        type: 'drop',
        tab: '1',
        side: 'right',
        folder: flatSub,
        move: false,
      });
      assert.strictEqual(flatMade.transfers.length, 1);
      flatListed[flatSub] = [file('c.txt'), file('d.txt')];
      flatMade.transfers[0]?.listener.event({ type: 'done', stopped: false });
      await waitFor(
        () =>
          flatMade.page
            .of('flatFiles')
            .slice(beforeDrop)
            .some((m) =>
              m.folders.some(
                (f) =>
                  f.under === `sub${path.sep}` &&
                  f.entries.some((e) => e.name === 'd.txt'),
              ),
            ),
        'flat view to refresh subfolder after drop',
      );

      await flatMade.send({
        type: 'goTo',
        tab: '1',
        side: 'right',
        folder: flatSub,
        to: other,
      });
      const beforeMove = flatMade.page.of('flatFiles').length;
      await flatMade.tool.dropped(flatMade.page, [movedOut], {
        type: 'drop',
        tab: '1',
        side: 'right',
        folder: other,
        move: true,
      });
      assert.strictEqual(flatMade.transfers.length, 2);
      flatListed[flatSub] = [file('d.txt')];
      flatMade.transfers[1]?.listener.event({ type: 'done', stopped: false });
      await waitFor(
        () =>
          flatMade.page
            .of('flatFiles')
            .slice(beforeMove)
            .some((m) =>
              m.folders.some(
                (f) =>
                  f.under === `sub${path.sep}` &&
                  f.entries.every((e) => e.name !== 'c.txt'),
              ),
            ),
        'flat view to refresh subfolder after nested move out',
      );
    } finally {
      removeFolder(work);
    }
  });
});
