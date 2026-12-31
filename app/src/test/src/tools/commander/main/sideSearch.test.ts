import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  noSearch,
  plainSearch,
  type Search,
} from '../../../../../lib/shared/searchOptions';
import { strings } from '../../../../../lib/shared/strings';
import { defaultRenameConfig } from '../../../../../tools/commander/shared/changeFiles';
import type { FileSearch } from '../../../../../tools/commander/shared/search';
import { defaultSettings, waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { SideSearch } from '../../../../../tools/commander/main/sideSearch';
import { newPane, Sides } from '../../../../../tools/commander/main/sides';
import { commander, plansOf, tab, type Listed } from './commanderFixtures';
import { CommanderPage } from './fakePage';
import { at, file, folder, root } from './entryFixtures';

const under = (...names: string[]) =>
  names.map((name) => `${name}${path.sep}`).join('');
const downloads = at('Downloads');
const inDownloads = (...names: string[]) => path.join(downloads, ...names);

const tree = (): Record<string, Listed> => ({
  [root]: [folder('Downloads'), folder('work')],
  [downloads]: [file('setup.exe'), file('readme.md'), folder('photos')],
  [inDownloads('photos')]: [
    file('cat.jpg'),
    { ...file('.secret.jpg'), hidden: true },
    folder('2024'),
  ],
  [inDownloads('photos', '2024')]: [file('dog.jpg')],
  [at('work')]: [file('notes.txt')],
});

const searchOf = (patch: Partial<FileSearch> = {}): FileSearch => ({
  names: noSearch,
  kind: 'all',
  subfolders: true,
  includeHidden: false,
  includeOnline: false,
  ...patch,
});

const foundFiles = (page: CommanderPage, from = 0) =>
  page
    .of('searchFiles')
    .slice(from)
    .flatMap((message) =>
      message.folders.map(
        (each) =>
          `${message.side} ${message.walk} ${each.under || '.'}: ${each.entries.map((entry) => entry.name).join(' ')}`,
      ),
    )
    .toSorted();

const progressOf = (page: CommanderPage) =>
  page.of('searchFiles').at(-1)?.progress;

const readAll = (page: CommanderPage, walk?: number) =>
  waitFor(() => {
    const last = page.of('searchFiles').at(-1);
    return (
      last?.progress.reading === false &&
      (walk === undefined || last.walk === walk)
    );
  }, 'the search of the folders');

suite('Commander tool file search', () => {
  test('searches files and folders recursively by name, excluding hidden items unless asked, and exits search mode on parent', async () => {
    const { tool, page, send } = commander(tree());
    await tool.show(page, tab);

    await send({
      type: 'search',
      tab: '1',
      side: 'right',
      folder: downloads,
      search: searchOf({
        names: { query: 'jpg', options: plainSearch },
      }),
    });
    await readAll(page);

    const listing = page.of('listing').at(-1);
    assert.strictEqual(listing?.search, 1);
    assert.strictEqual(listing?.folder, downloads);
    assert.deepStrictEqual(foundFiles(page), [
      `right 1 ${under('photos', '2024')}: dog.jpg`,
      `right 1 ${under('photos')}: cat.jpg`,
    ]);
    assert.deepStrictEqual(progressOf(page), {
      reading: false,
      stopped: false,
      folders: 3,
      failed: 0,
      matched: 2,
      skippedOnline: 0,
    });

    await send({ type: 'open', tab: '1', side: 'right', name: '..' });
    const after = page.of('listing').at(-1);
    assert.strictEqual(after?.search, undefined);
    assert.strictEqual(after?.folder, downloads);
    assert.deepStrictEqual(
      after?.entries.map((entry) => entry.name),
      ['setup.exe', 'readme.md', 'photos'],
    );
  });

  test('resolves a typed Search in path and opens a found item in its containing folder on the other side', async () => {
    const { tool, page, send } = commander(tree());
    await tool.show(page, tab);

    await send({
      type: 'search',
      tab: '1',
      side: 'left',
      folder: 'Downloads',
      search: searchOf({
        names: { query: 'dog', options: plainSearch },
      }),
    });
    await readAll(page);
    assert.deepStrictEqual(foundFiles(page), [
      `left 1 ${under('photos', '2024')}: dog.jpg`,
    ]);

    await send({
      type: 'openOnSide',
      tab: '1',
      from: 'left',
      side: 'right',
      name: `${under('photos', '2024')}dog.jpg`,
    });
    const opened = page.of('listing').findLast((each) => each.side === 'right');
    assert.strictEqual(opened?.folder, inDownloads('photos', '2024'));
    assert.strictEqual(opened?.selected, 'dog.jpg');
  });

  test('stops an in-progress search and keeps the matches already found', async () => {
    const { tool, page, send, searching } = commander(tree());
    let calls = 0;
    let releaseSecond: (() => void) | undefined;
    searching.walker = {
      walk: (_step, signal) => {
        calls++;
        if (calls === 1) {
          return Promise.resolve({
            folders: [{ under: '', entries: [file('readme.md')] }],
            rest: [{ under: under('photos'), hidden: false }],
            walked: 1,
            failed: 0,
            matched: 1,
            skippedOnline: 0,
          });
        }
        return new Promise((resolve) => {
          const done = () =>
            resolve({
              folders: [],
              rest: [],
              walked: 0,
              failed: 0,
              matched: 0,
              skippedOnline: 0,
            });
          signal.addEventListener('abort', done, { once: true });
          releaseSecond = done;
        });
      },
    };
    await tool.show(page, tab);

    await send({
      type: 'search',
      tab: '1',
      side: 'left',
      folder: downloads,
      search: searchOf({
        names: { query: 'readme', options: plainSearch },
      }),
    });
    await waitFor(
      () => page.of('searchFiles').length > 0 && releaseSecond !== undefined,
      'the first search part',
    );
    await send({ type: 'stopReading', tab: '1', side: 'left' });
    await readAll(page);

    assert.strictEqual(progressOf(page)?.stopped, true);
    assert.deepStrictEqual(foundFiles(page), ['left 1 .: readme.md']);
  });

  test('passes the content query to the viewer on F3 when viewing a match from content search, and views normally after a name-only search', async () => {
    const { tool, page, send, searching, viewed, viewedFound } =
      commander(tree());
    const contents: Search = {
      query: 'needle',
      options: { ...plainSearch, caseSensitive: true },
    };
    searching.walker = {
      walk: () =>
        Promise.resolve({
          folders: [{ under: '', entries: [file('readme.md')] }],
          rest: [],
          walked: 1,
          failed: 0,
          matched: 1,
          skippedOnline: 0,
        }),
    };
    await tool.show(page, tab);

    await send({
      type: 'search',
      tab: '1',
      side: 'left',
      folder: downloads,
      search: searchOf({ contents, kind: 'files' }),
    });
    await readAll(page);

    await send({ type: 'view', tab: '1', side: 'left', name: 'readme.md' });
    assert.deepStrictEqual(viewedFound, [
      { file: inDownloads('readme.md'), search: contents },
    ]);
    assert.deepStrictEqual(viewed, []);

    await send({
      type: 'search',
      tab: '1',
      side: 'left',
      folder: downloads,
      search: searchOf({ names: { query: 'readme', options: plainSearch } }),
    });
    await readAll(page);

    await send({ type: 'view', tab: '1', side: 'left', name: 'readme.md' });
    assert.deepStrictEqual(viewed, [inDownloads('readme.md')]);
    assert.strictEqual(viewedFound.length, 1);
  });

  test('reports worker failures and slow regexes cleanly with notices and stopped status', async () => {
    const { tool, page, send, searching, notices } = commander(tree());
    searching.walker = {
      walk: () => Promise.reject(new Error('worker crashed')),
    };
    await tool.show(page, tab);

    await send({
      type: 'search',
      tab: '1',
      side: 'left',
      folder: downloads,
      search: searchOf({ names: { query: 'readme', options: plainSearch } }),
    });
    await readAll(page);

    assert.strictEqual(progressOf(page)?.stopped, true);
    assert.strictEqual(progressOf(page)?.failed, 1);
    assert.ok(notices.some((notice) => notice.level === 'error'));

    const slowCase = commander(tree());
    slowCase.searching.walker = {
      walk: () =>
        Promise.resolve({
          folders: [],
          rest: [{ under: under('photos'), hidden: false }],
          walked: 1,
          failed: 0,
          matched: 0,
          skippedOnline: 0,
          slow: true,
        }),
    };
    await slowCase.tool.show(slowCase.page, tab);
    await slowCase.send({
      type: 'search',
      tab: '1',
      side: 'left',
      folder: downloads,
      search: searchOf({ names: { query: 'readme', options: plainSearch } }),
    });
    await readAll(slowCase.page);

    assert.strictEqual(progressOf(slowCase.page)?.stopped, true);
    assert.deepStrictEqual(
      slowCase.notices.map((notice) => notice.message),
      [strings.find.tooSlow],
    );
  });

  test('removes and re-keys descendants when deleting or renaming a matched folder, exits search on navigating to search root, and resends matches when moving the tab to another window', async () => {
    const { tool, page, send, transfers } = commander(tree());
    await tool.show(page, tab);

    await send({
      type: 'search',
      tab: '1',
      side: 'left',
      folder: downloads,
      search: searchOf({ names: { query: 'o', options: plainSearch } }),
    });
    await readAll(page);
    assert.deepStrictEqual(foundFiles(page), [
      'left 1 .: photos',
      `left 1 ${under('photos', '2024')}: dog.jpg`,
    ]);

    const otherWindow = new CommanderPage();
    await tool.show(otherWindow, tab);
    assert.deepStrictEqual(foundFiles(otherWindow), [
      'left 1 .: photos',
      `left 1 ${under('photos', '2024')}: dog.jpg`,
    ]);
    assert.strictEqual(progressOf(otherWindow)?.reading, false);

    const beforeRename = otherWindow.of('searchFiles').length;
    await send(
      {
        type: 'rename',
        tab: '1',
        side: 'left',
        folder: downloads,
        name: 'photos',
        to: 'pics',
      },
      otherWindow,
    );
    const afterRename = otherWindow.of('searchFiles').slice(beforeRename);
    assert.ok(
      afterRename.some((message) =>
        message.folders.some(
          (each) =>
            each.under === under('pics', '2024') &&
            each.entries.some((entry) => entry.name === 'dog.jpg'),
        ),
      ),
    );
    assert.ok(
      afterRename.some((message) =>
        message.folders.some(
          (each) =>
            each.under === under('photos', '2024') && each.entries.length === 0,
        ),
      ),
    );

    const beforeDelete = otherWindow.of('searchFiles').length;
    await send(
      {
        type: 'delete',
        tab: '1',
        side: 'left',
        names: ['pics'],
        permanently: true,
      },
      otherWindow,
    );
    transfers.at(-1)?.listener.event({ type: 'done', stopped: false });
    await waitFor(
      () => otherWindow.of('searchFiles').length > beforeDelete,
      'folder and descendants removed from search results',
    );
    assert.strictEqual(progressOf(otherWindow)?.matched, 0);

    await send(
      {
        type: 'goTo',
        tab: '1',
        side: 'left',
        folder: downloads,
        to: downloads,
      },
      otherWindow,
    );
    const exited = otherWindow
      .of('listing')
      .findLast((each) => each.side === 'left');
    assert.strictEqual(exited?.search, undefined);
    assert.strictEqual(exited?.folder, downloads);
  });

  test('extracts nested files and folders cleanly from archive search results and refreshes results on archive deletion', async () => {
    const work = tempFolder('archive-search');
    try {
      const zip = at('bundle.zip');
      const { tool, page, send, archived, copies, viewed, transfers } =
        commander({
          [root]: [file('bundle.zip')],
          [at('out')]: [],
        });
      copies.folder = work;
      const items = [
        {
          path: 'sub/deep/target.txt',
          folder: false,
          size: 5,
          modified: 0,
          encrypted: false,
          hiddenAttribute: false,
          link: false,
        },
      ];
      archived.set(zip, items);
      await tool.show(page, tab);
      await send({
        type: 'enterArchive',
        tab: '1',
        side: 'left',
        name: 'bundle.zip',
      });

      await send({
        type: 'search',
        tab: '1',
        side: 'left',
        folder: zip,
        search: searchOf({ names: { query: 'target', options: plainSearch } }),
      });
      await readAll(page);
      assert.deepStrictEqual(foundFiles(page), [
        `left 1 ${under('sub', 'deep')}: target.txt`,
      ]);

      await send({
        type: 'view',
        tab: '1',
        side: 'left',
        name: `${under('sub', 'deep')}target.txt`,
      });
      assert.strictEqual(viewed.length, 1);
      assert.strictEqual(path.basename(viewed[0] ?? ''), 'target.txt');
      assert.strictEqual(fs.statSync(viewed[0] ?? '').isFile(), true);

      await send({
        type: 'search',
        tab: '1',
        side: 'left',
        folder: zip,
        search: searchOf({ names: { query: 'e', options: plainSearch } }),
      });
      await readAll(page, 2);
      await send({
        type: 'transfer',
        tab: '1',
        side: 'left',
        names: [`${under('sub')}deep`, `${under('sub', 'deep')}target.txt`],
        target: root,
        move: false,
      });
      await waitFor(
        () => plansOf(transfers).length > 0,
        'archive folder transfer',
      );
      const [plan] = plansOf(transfers);
      assert.strictEqual(plan?.sources.length, 1);
      assert.strictEqual(path.basename(plan?.sources[0] ?? ''), 'deep');
      assert.strictEqual(
        fs.statSync(plan?.sources[0] ?? '').isDirectory(),
        true,
      );
      assert.strictEqual(
        fs.existsSync(path.join(plan?.sources[0] ?? '', 'target.txt')),
        true,
      );

      await send({
        type: 'transfer',
        tab: '1',
        side: 'left',
        names: [`${under('sub')}deep`],
        target: root,
        move: true,
      });
      await waitFor(
        () => plansOf(transfers).length > 1,
        'archive folder move transfer',
      );
      transfers.at(-1)?.listener.event({ type: 'done', stopped: true });
      await readAll(page, 3);
      assert.strictEqual(progressOf(page)?.matched, 2);

      archived.set(zip, []);
      await send({
        type: 'delete',
        tab: '1',
        side: 'left',
        names: [`${under('sub')}deep`],
        permanently: true,
      });
      await readAll(page, 4);
      assert.strictEqual(progressOf(page)?.matched, 0);
    } finally {
      removeFolder(work);
    }
  });

  test('batch-renames nested and swapped search results via Change Files without doubling subfolder paths', async () => {
    const { tool, page, send } = commander(
      {
        [root]: [folder('Downloads')],
        [downloads]: [file('a.jpg'), file('b.jpg'), folder('photos')],
        [inDownloads('photos')]: [file('cat.jpg')],
      },
      [],
      undefined,
      undefined,
      process.platform,
    );
    await tool.show(page, tab);

    await send({
      type: 'search',
      tab: '1',
      side: 'left',
      folder: downloads,
      search: searchOf({ names: { query: 'jpg', options: plainSearch } }),
    });
    await readAll(page);

    const nestedFrom = `${under('photos')}cat.jpg`;
    const nestedTo = `${under('photos')}kitten.jpg`;
    await send({
      type: 'openChangeFiles',
      tab: '1',
      side: 'left',
      folder: downloads,
      names: ['a.jpg', 'b.jpg', nestedFrom],
      initialTab: 'rename',
    });

    const beforeRename = page.of('searchFiles').length;
    await send({
      type: 'applyChangeRename',
      tab: '1',
      pairs: [
        { from: 'a.jpg', to: 'b.jpg' },
        { from: 'b.jpg', to: 'a.jpg' },
        { from: nestedFrom, to: nestedTo },
      ],
      config: defaultRenameConfig,
    });

    const updates = page.of('searchFiles').slice(beforeRename);
    assert.ok(
      updates.some((message) =>
        message.folders.some(
          (each) =>
            each.under === under('photos') &&
            each.entries.length === 1 &&
            each.entries[0]?.name === 'kitten.jpg',
        ),
      ),
    );
    assert.ok(
      updates.every((message) =>
        message.folders.every(
          (each) =>
            !each.under.includes(`${under('photos')}${under('photos')}`),
        ),
      ),
    );
    assert.ok(
      updates.some((message) =>
        message.folders.some(
          (each) =>
            each.under === '' &&
            each.entries
              .map((entry) => entry.name)
              .toSorted()
              .join(' ') === 'a.jpg b.jpg',
        ),
      ),
    );
  });

  test('does not start an orphaned search when the tab closes while typedPath resolves to the current folder', async () => {
    const gate = Promise.withResolvers<string | undefined>();
    let walked = 0;
    const sides = new Sides();
    const page = new CommanderPage();
    const left = newPane(root);
    const right = newPane(root);
    sides.panes.set('1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: '1', watching: new Map() });
    const sideSearch = new SideSearch(
      {
        platform: 'win32',
        codePage: () => Promise.resolve('utf-8'),
        settings: () => defaultSettings().tools.commander,
        knownFolder: () => gate.promise,
        searchWalker: {
          walk: () => {
            walked += 1;
            return Promise.resolve({
              folders: [],
              rest: [],
              walked: 0,
              matched: 0,
              failed: 0,
              skippedOnline: 0,
            });
          },
          close: () => {},
        },
      },
      sides,
      {
        listed: () => Promise.resolve({ entries: [] }),
        postListing: () => {},
        list: () => Promise.resolve(),
        endFlat: () => {},
        endSizing: () => {},
        endDuplicates: () => {},
        searchRead: () => {},
        refuse: () => {},
      },
    );
    const searching = sideSearch.search(page, {
      type: 'search',
      tab: '1',
      side: 'left',
      folder: 'shell:downloads',
      search: searchOf({ names: { query: 'a', options: plainSearch } }),
    });
    sides.panes.delete('1');
    sides.shown.delete(page);
    gate.resolve(root);
    await searching;
    await new Promise((resolve) => setTimeout(resolve, 10));
    assert.strictEqual(walked, 0);
    assert.strictEqual(left.search, undefined);
  });

  test('drops a search when the pane navigates elsewhere while typedPath resolves', async () => {
    const gate = Promise.withResolvers<string | undefined>();
    let walked = 0;
    let listed = 0;
    const sides = new Sides();
    const page = new CommanderPage();
    const left = newPane(root);
    const right = newPane(root);
    sides.panes.set('1', { left, right, active: 'left' });
    sides.shown.set(page, { tab: '1', watching: new Map() });
    const sideSearch = new SideSearch(
      {
        platform: 'win32',
        codePage: () => Promise.resolve('utf-8'),
        settings: () => defaultSettings().tools.commander,
        knownFolder: () => gate.promise,
        searchWalker: {
          walk: () => {
            walked += 1;
            return Promise.resolve({
              folders: [],
              rest: [],
              walked: 0,
              matched: 0,
              failed: 0,
              skippedOnline: 0,
            });
          },
          close: () => {},
        },
      },
      sides,
      {
        listed: () => Promise.resolve({ entries: [] }),
        postListing: () => {},
        list: () => {
          listed += 1;
          return Promise.resolve();
        },
        endFlat: () => {},
        endSizing: () => {},
        endDuplicates: () => {},
        searchRead: () => {},
        refuse: () => {},
      },
    );
    const searching = sideSearch.search(page, {
      type: 'search',
      tab: '1',
      side: 'left',
      folder: 'shell:downloads',
      search: searchOf({ names: { query: 'a', options: plainSearch } }),
    });
    left.folder = downloads;
    left.asked += 1;
    gate.resolve(at('work'));
    await searching;
    assert.strictEqual(listed, 0);
    assert.strictEqual(walked, 0);
    assert.strictEqual(left.search, undefined);
  });
});
