import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { noSearch, plainSearch } from '../../../../../lib/shared/searchOptions';
import type { FileSearch } from '../../../../../tools/commander/shared/search';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { commander, plansOf, tab } from './commanderFixtures';
import { CommanderPage } from './fakePage';
import { at, file, folder, root } from './entryFixtures';

const under = (...names: string[]) =>
  names.map((name) => `${name}${path.sep}`).join('');
const downloads = at('Downloads');
const inDownloads = (...names: string[]) => path.join(downloads, ...names);

const searchOf = (patch: Partial<FileSearch> = {}): FileSearch => ({
  names: noSearch,
  kind: 'all',
  subfolders: true,
  includeHidden: false,
  includeOnline: false,
  ...patch,
});

const readAll = (page: CommanderPage, walk?: number) =>
  waitFor(() => {
    const last = page.of('searchFiles').at(-1);
    return (
      last?.progress.reading === false &&
      (walk === undefined || last.walk === walk)
    );
  }, 'the search of the folders');

suite('Commander search selection deduplication', () => {
  test('deduplicates selected descendants of selected folders across disk search copy, move, archive transferIn, delete, trash, pack, clipboard, and drag', async () => {
    const made = commander({
      [root]: [folder('Downloads'), folder('out'), file('dest.zip')],
      [downloads]: [file('readme.md'), folder('photos'), folder('photos2')],
      [inDownloads('photos')]: [folder('2024'), file('cat.jpg')],
      [inDownloads('photos', '2024')]: [file('dog.jpg')],
      [inDownloads('photos2')]: [file('bird.jpg')],
      [at('out')]: [],
    });
    const {
      tool,
      page,
      send,
      transfers,
      trashed,
      packed,
      clipboard,
      dragged,
      archived,
      changedInArchives,
    } = made;
    archived.set(at('dest.zip'), [
      {
        path: 'dog.jpg',
        folder: false,
        size: 3,
        modified: 0,
        encrypted: false,
        hiddenAttribute: false,
        link: false,
      },
    ]);
    await tool.show(page, tab);
    await send({ type: 'open', tab: '1', side: 'right', name: 'out' });

    const runSearch = async (walk: number) => {
      await send({
        type: 'search',
        tab: '1',
        side: 'left',
        folder: downloads,
        search: searchOf({
          names: { query: '.', options: { ...plainSearch, regex: true } },
        }),
      });
      await readAll(page, walk);
    };
    await runSearch(1);

    const names = [
      `${under('photos', '2024')}dog.jpg`,
      `${under('photos')}2024`,
      'photos',
      'photos',
      `${under('photos2')}bird.jpg`,
      'readme.md',
      'readme.md',
    ];
    const expectedNames = [
      'photos',
      `${under('photos2')}bird.jpg`,
      'readme.md',
    ];
    const expectedSources = expectedNames.map((name) =>
      path.join(downloads, name),
    );

    await send({
      type: 'transfer',
      tab: '1',
      side: 'left',
      names,
      target: at('out'),
      move: false,
    });
    assert.deepStrictEqual(plansOf(transfers).at(-1)?.sources, expectedSources);
    transfers.at(-1)?.listener.event({ type: 'done', stopped: false });
    await made.settled();

    await send({
      type: 'pack',
      tab: '1',
      side: 'left',
      folder: downloads,
      names,
      archive: at('out', 'bundle.zip'),
      format: 'zip',
      level: 'normal',
    });
    await waitFor(() => packed.length === 1, 'packed from search');
    await made.settled();
    assert.deepStrictEqual(packed[0]?.items, expectedNames);

    await send({ type: 'copyToClipboard', tab: '1', side: 'left', names });
    assert.deepStrictEqual(clipboard.files, expectedSources);

    await send({ type: 'drag', tab: '1', side: 'left', names });
    assert.deepStrictEqual(dragged, [expectedSources]);

    await send({ type: 'open', tab: '1', side: 'right', name: '..' });
    await send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'dest.zip',
    });
    await send({
      type: 'transfer',
      tab: '1',
      side: 'left',
      names,
      target: at('dest.zip'),
      move: false,
    });
    await waitFor(
      () => changedInArchives.length === 1,
      'transferIn into archive from search',
    );
    await made.settled();
    assert.deepStrictEqual(page.of('askExisting'), []);
    assert.deepStrictEqual(changedInArchives[0], [
      'add',
      at('dest.zip'),
      [],
      downloads,
      expectedNames,
    ]);

    await send({ type: 'open', tab: '1', side: 'right', name: '..' });
    await send({ type: 'open', tab: '1', side: 'right', name: 'out' });
    await send({
      type: 'transfer',
      tab: '1',
      side: 'left',
      names,
      target: at('out'),
      move: true,
    });
    assert.deepStrictEqual(plansOf(transfers).at(-1)?.sources, expectedSources);
    transfers.at(-1)?.listener.event({ type: 'done', stopped: false });
    await made.settled();

    await runSearch(2);
    await send({
      type: 'delete',
      tab: '1',
      side: 'left',
      names,
      permanently: true,
    });
    assert.deepStrictEqual(plansOf(transfers).at(-1)?.sources, expectedSources);
    transfers.at(-1)?.listener.event({ type: 'done', stopped: false });
    await made.settled();

    await runSearch(3);
    const transfersBeforeTrash = page.of('transfer').length;
    await send({
      type: 'delete',
      tab: '1',
      side: 'left',
      names,
      permanently: false,
    });
    await waitFor(
      () =>
        page.of('transfer').length > transfersBeforeTrash &&
        page.of('transfer').at(-1)?.view === undefined,
      'trash transfer from search to finish',
    );
    await made.settled();
    assert.deepStrictEqual(trashed, expectedSources);
  });

  test('prunes archive search descendants and duplicates across transferBetween, transferOut, deleteInArchive, and copyToClipboard while keeping distinct-case archive folders separate on Windows, and ignores symlink folders as ancestors', async () => {
    const work = tempFolder('archive-search-between');
    try {
      const made = commander(
        {
          [root]: [file('from.zip'), file('into.zip'), folder('out')],
          [at('out')]: [],
        },
        [],
        undefined,
        undefined,
        'win32',
      );
      made.copies.folder = work;
      made.archived.set(at('from.zip'), [
        {
          path: 'Docs/readme.md',
          folder: false,
          size: 5,
          modified: 0,
          encrypted: false,
          hiddenAttribute: false,
          link: false,
        },
        {
          path: 'docs/other.md',
          folder: false,
          size: 5,
          modified: 0,
          encrypted: false,
          hiddenAttribute: false,
          link: false,
        },
      ]);
      made.archived.set(at('into.zip'), [
        {
          path: 'readme.md',
          folder: false,
          size: 3,
          modified: 0,
          encrypted: false,
          hiddenAttribute: false,
          link: false,
        },
      ]);
      await made.tool.show(made.page, tab);
      await made.send({
        type: 'enterArchive',
        tab: '1',
        side: 'left',
        name: 'from.zip',
      });
      await made.send({
        type: 'enterArchive',
        tab: '1',
        side: 'right',
        name: 'into.zip',
      });
      await made.send({
        type: 'search',
        tab: '1',
        side: 'left',
        folder: at('from.zip'),
        search: searchOf({
          names: { query: '.', options: { ...plainSearch, regex: true } },
        }),
      });
      await readAll(made.page);

      const archiveSelection = [
        `${under('Docs')}readme.md`,
        'Docs',
        'Docs',
        `${under('docs')}other.md`,
        `${under('docs')}other.md`,
      ];

      await made.send({
        type: 'transfer',
        tab: '1',
        side: 'left',
        names: archiveSelection,
        target: at('into.zip'),
        move: false,
      });
      await waitFor(
        () => made.changedInArchives.length === 2,
        'archive-to-archive transfer from search',
      );
      await made.settled();
      assert.deepStrictEqual(made.page.of('askExisting'), []);
      assert.deepStrictEqual(made.extracted.at(-1), ['Docs', 'docs/other.md']);

      await made.send({
        type: 'copyToClipboard',
        tab: '1',
        side: 'left',
        names: archiveSelection,
      });
      assert.deepStrictEqual(
        made.clipboard.files.map((each) => path.basename(each)),
        ['Docs', 'other.md'],
      );

      await made.send({ type: 'open', tab: '1', side: 'right', name: '..' });
      await made.send({ type: 'open', tab: '1', side: 'right', name: 'out' });
      const transfersBeforeOut = made.page.of('transfer').length;
      await made.send({
        type: 'transfer',
        tab: '1',
        side: 'left',
        names: [`${under('Docs')}readme.md`, 'Docs', 'Docs'],
        target: at('out'),
        move: false,
      });
      await waitFor(
        () => plansOf(made.transfers).length === 1,
        'archive transferOut from search',
      );
      const outView = made.page
        .of('transfer')
        .slice(transfersBeforeOut)
        .find((each) => each.view !== undefined)?.view;
      assert.strictEqual(outView?.items, 1);
      assert.strictEqual(outView?.name, path.join(at('from.zip'), 'Docs'));
      made.transfers.at(-1)?.listener.event({ type: 'done', stopped: false });
      await made.settled();

      const transfersBeforeDelete = made.page.of('transfer').length;
      await made.send({
        type: 'delete',
        tab: '1',
        side: 'left',
        names: [`${under('Docs')}readme.md`, 'Docs', 'Docs'],
        permanently: true,
      });
      await waitFor(
        () => made.removedFromArchives.length === 1,
        'archive deleteInArchive from search',
      );
      await made.settled();
      assert.deepStrictEqual(made.removedFromArchives[0], [
        at('from.zip'),
        ['Docs'],
      ]);
      const deleteView = made.page
        .of('transfer')
        .slice(transfersBeforeDelete)
        .find((each) => each.view !== undefined)?.view;
      assert.strictEqual(deleteView?.items, 1);
      assert.strictEqual(deleteView?.name, path.join(at('from.zip'), 'Docs'));

      const linux = commander(
        {
          [root]: [folder('Downloads'), folder('out')],
          [downloads]: [folder('Photos'), folder('photos')],
          [inDownloads('Photos')]: [file('a.jpg')],
          [inDownloads('photos')]: [file('b.jpg')],
          [at('out')]: [],
        },
        [],
        undefined,
        undefined,
        'linux',
      );
      await linux.tool.show(linux.page, tab);
      await linux.send({ type: 'open', tab: '1', side: 'right', name: 'out' });
      await linux.send({
        type: 'search',
        tab: '1',
        side: 'left',
        folder: downloads,
        search: searchOf({
          names: { query: '.', options: { ...plainSearch, regex: true } },
        }),
      });
      await readAll(linux.page);
      await linux.send({
        type: 'transfer',
        tab: '1',
        side: 'left',
        names: ['Photos', `${under('photos')}b.jpg`],
        target: at('out'),
        move: false,
      });
      assert.deepStrictEqual(plansOf(linux.transfers).at(-1)?.sources, [
        inDownloads('Photos'),
        inDownloads('photos', 'b.jpg'),
      ]);

      const win = commander(
        {
          [root]: [folder('Downloads'), folder('out')],
          [downloads]: [folder('Photos')],
          [inDownloads('Photos')]: [file('a.jpg')],
          [at('out')]: [],
        },
        [],
        undefined,
        undefined,
        'win32',
      );
      await win.tool.show(win.page, tab);
      await win.send({ type: 'open', tab: '1', side: 'right', name: 'out' });
      win.searching.walker = {
        walk: () =>
          Promise.resolve({
            folders: [
              {
                under: '',
                entries: [
                  folder('Photos'),
                  { ...folder('Linked'), link: true },
                ],
              },
              { under: under('photos'), entries: [file('a.jpg')] },
              { under: under('linked'), entries: [file('keep.jpg')] },
            ],
            rest: [],
            walked: 1,
            failed: 0,
            matched: 4,
            skippedOnline: 0,
          }),
      };
      await win.send({
        type: 'search',
        tab: '1',
        side: 'left',
        folder: downloads,
        search: searchOf({ names: { query: 'a', options: plainSearch } }),
      });
      await readAll(win.page);
      await win.send({
        type: 'transfer',
        tab: '1',
        side: 'left',
        names: [
          `${under('photos')}a.jpg`,
          'Photos',
          'Linked',
          `${under('linked')}keep.jpg`,
        ],
        target: at('out'),
        move: false,
      });
      assert.deepStrictEqual(plansOf(win.transfers).at(-1)?.sources, [
        inDownloads('Photos'),
        inDownloads('Linked'),
        inDownloads('linked', 'keep.jpg'),
      ]);
    } finally {
      removeFolder(work);
    }
  });
});
