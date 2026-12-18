import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import type { Tab } from '../../../../../shell/main/toolContract';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { ViewerPage, viewer } from './viewerFixtures';
import { pathParts } from '../../../../../lib/shared/pathParts';
import { strings } from '../../../../../lib/shared/strings';
import { viewedFileUrl } from '../../../../../tools/viewer/shared/files';
import { webImageUrl } from '../../../../../tools/viewer/shared/webImages';
import { plainSearch } from '../../../../../lib/shared/searchOptions';

const hash = '0123456789abcdef0123456789abcdef01234567';
const otherHash = 'fedcba9876543210fedcba9876543210fedcba98';

const versionOf = (root: string): Tab => ({
  id: '3',
  tool: 'viewer',
  root,
  version: { rev: hash, file: root },
});

suite('Viewer tool', () => {
  let opened: string;

  beforeEach(() => {
    opened = tempFolder('viewer');
  });

  afterEach(() => removeFolder(opened));

  test('names a tab after its file, leaving it the icon of the viewer, and gives its file as the path of the tab, which the menu of a path offers to copy or open elsewhere', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one');
    const { tool, page } = viewer();
    const viewing: Tab = { id: '3', tool: 'viewer', root: notes };

    assert.deepStrictEqual(tool.names([viewing]).get('3'), {
      name: 'notes.txt',
    });
    assert.strictEqual(tool.pathOf(viewing), notes);
    await tool.show(page, viewing);
    assert.deepStrictEqual(page.of('show'), [
      { type: 'show', tab: '3', file: notes },
    ]);
  });

  test('reads the rows of a file viewed in one window while another shows another tab, answering only the page that views it, as the page is not trusted', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one\ntwo\n');
    const { tool, page, send } = viewer();
    const other = new ViewerPage();
    await tool.show(page, { id: '3', tool: 'viewer', root: notes });
    await tool.show(other, { id: '4', tool: 'viewer', root: notes });
    const rows = {
      type: 'readRows',
      tab: '3',
      encoding: 'utf-8',
      anchor: 0,
      exact: true,
      before: 0,
      after: 2,
      least: 0,
    } as const;
    await send({ ...rows, request: 1 }, other);
    await send({ ...rows, request: 2 });
    assert.deepStrictEqual(other.of('rows'), []);
    assert.deepStrictEqual(
      page.of('rows').map((answer) => answer.rows.map((row) => row.text)),
      [['one', 'two']],
    );
  });

  test('views a version of a file from the copy git makes of it, under the path of the file, which need not be there, the looks of its parts following that path', async () => {
    const copy = path.join(opened, 'copies', 'notes.txt');
    fs.mkdirSync(path.dirname(copy));
    fs.writeFileSync(copy, 'old\ntext\n');
    const notes = path.join(opened, '.gone', 'notes.txt');
    const { tool, page, send, versions } = viewer();
    versions.set(`${hash} ${notes}`, copy);

    await tool.show(page, versionOf(notes));
    assert.deepStrictEqual(page.of('show'), [
      { type: 'show', tab: '3', file: notes, version: hash },
    ]);
    const [viewing] = page.of('viewing');
    assert.deepStrictEqual(
      [viewing?.size, viewing?.hidden],
      [
        9,
        pathParts(notes).map((part) =>
          path.basename(part.path).startsWith('.'),
        ),
      ],
    );
    await send({
      type: 'readRows',
      tab: '3',
      encoding: 'utf-8',
      anchor: 0,
      exact: true,
      before: 0,
      after: 2,
      least: 0,
      request: 1,
    });
    assert.deepStrictEqual(
      page.of('rows').map((answer) => answer.rows.map((row) => row.text)),
      [['old', 'text']],
    );
  });

  test('serves the preview of a version from its copy rather than the file on disk', async () => {
    const copy = path.join(opened, 'copies', 'logo.png');
    fs.mkdirSync(path.dirname(copy));
    fs.writeFileSync(copy, 'old pixels');
    const logo = path.join(opened, 'logo.png');
    fs.writeFileSync(logo, 'new pixels');
    const { tool, page, tabs, versions } = viewer();
    versions.set(`${hash} ${logo}`, copy);
    tabs.push(versionOf(logo));
    await tool.show(page, versionOf(logo));

    const served = await tool.file(
      new URL(`app://app${viewedFileUrl('3', logo)}`),
      null,
    );
    assert.strictEqual(served.status, 200);
    assert.strictEqual(await served.text(), 'old pixels');
  });

  test('serves the file on disk once its tab shows it again after a version of it, as the copy of the version was served under the title of the file', async () => {
    const copy = path.join(opened, 'copies', 'logo.png');
    fs.mkdirSync(path.dirname(copy));
    fs.writeFileSync(copy, 'old pixels');
    const logo = path.join(opened, 'logo.png');
    fs.writeFileSync(logo, 'new pixels');
    const { tool, page, tabs, versions } = viewer();
    versions.set(`${hash} ${logo}`, copy);
    tabs.push(versionOf(logo));
    await tool.show(page, versionOf(logo));
    const onDisk = { id: '3', tool: 'viewer', root: logo } as const;
    tabs.splice(0, tabs.length, onDisk);
    await tool.show(page, onDisk);

    const served = await tool.file(
      new URL(`app://app${viewedFileUrl('3', logo)}`),
      null,
    );
    assert.strictEqual(await served.text(), 'new pixels');
  });

  test('views the file on disk shown after a version whose copy git was still making, rather than the version once its copy comes, as the late copy took the tab over under the title of the file', async () => {
    const copy = path.join(opened, 'copies', 'notes.txt');
    fs.mkdirSync(path.dirname(copy));
    fs.writeFileSync(copy, 'the old version, longer');
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'new');
    const { tool, page, tabs, versions, copying } = viewer();
    versions.set(`${hash} ${notes}`, copy);
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    copying.until = held;
    tabs.push(versionOf(notes));
    const showingVersion = tool.show(page, versionOf(notes));
    const onDisk = { id: '3', tool: 'viewer', root: notes } as const;
    tabs.splice(0, tabs.length, onDisk);
    await tool.show(page, onDisk);
    release();
    await showingVersion;

    assert.deepStrictEqual(
      page.of('viewing').map(({ size }) => size),
      [3],
    );
  });

  test('says a version is not there to view when git can no longer give it', async () => {
    const notes = path.join(opened, 'notes.txt');
    const { tool, page } = viewer();

    await tool.show(page, versionOf(notes));
    assert.deepStrictEqual(page.of('viewing'), [
      {
        type: 'viewing',
        tab: '3',
        size: undefined,
        error: strings.diff.viewMissing(notes),
      },
    ]);
  });

  test('edits the .editorconfig that sets the tab width of the file a tab views, found again by the main process rather than named by the page, and nothing where none does', async () => {
    const go = path.join(opened, 'main.go');
    const notes = path.join(opened, 'plain.txt');
    fs.writeFileSync(go, 'package main');
    fs.writeFileSync(notes, 'one');
    const { tool, page, tabs, send, edited } = viewer();
    const goTab: Tab = { id: '4', tool: 'viewer', root: go };
    const notesTab: Tab = { id: '5', tool: 'viewer', root: notes };
    tabs.push(goTab, notesTab);
    await tool.show(page, goTab);
    await send({ type: 'editTabSizeSource', tab: '4' });
    await tool.show(page, notesTab);
    await send({ type: 'editTabSizeSource', tab: '5' });
    await send({ type: 'editTabSizeSource', tab: '4' });
    assert.deepStrictEqual(edited, [
      { file: '.editorconfig', at: { byte: 0 } },
    ]);
  });

  test('refuses to edit a version, saying why, as only the file on disk can be edited', async () => {
    const copy = path.join(opened, 'notes.txt');
    fs.writeFileSync(copy, 'old');
    const notes = path.join(opened, 'src', 'notes.txt');
    const { tool, page, tabs, send, versions, edited, notices } = viewer();
    versions.set(`${hash} ${notes}`, copy);
    tabs.push(versionOf(notes));
    await tool.show(page, versionOf(notes));

    await send({ type: 'editViewed', tab: '3', at: 0 });
    assert.deepStrictEqual(edited, []);
    assert.deepStrictEqual(notices, [
      { level: 'error', message: strings.viewer.versionNotEdited(notes) },
    ]);
  });

  test('lists the versions of the file a tab shows once it is shown, those of the file whose history a version is of, saying whether that file is on disk and the index holds a version of its own', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one');
    const old = path.join(opened, 'old.txt');
    const { tool, page, histories } = viewer();
    const listed = {
      versions: [
        { rev: hash, path: notes, date: 2000, subject: 'two', gone: false },
        { rev: otherHash, path: old, date: 1000, subject: 'one', gone: false },
      ],
      staged: true,
      changed: false,
    };
    histories.set(notes, listed);

    await tool.show(page, { id: '3', tool: 'viewer', root: notes });
    await tool.show(page, {
      id: '4',
      tool: 'viewer',
      root: old,
      version: { rev: otherHash, file: notes },
    });
    await tool.show(page, {
      id: '5',
      tool: 'viewer',
      root: path.join(opened, 'untracked.txt'),
    });
    assert.deepStrictEqual(page.of('versions'), [
      { type: 'versions', tab: '3', ...listed, onDisk: true },
      { type: 'versions', tab: '4', ...listed, onDisk: true },
    ]);
  });

  test('switches a tab to a version it listed, keeping the file whose history it is, and back to that file on disk, but to no version it did not list or that is gone', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one');
    const old = path.join(opened, 'old.txt');
    const copy = path.join(opened, 'copy.txt');
    fs.writeFileSync(copy, 'old');
    const { tool, page, send, tabs, histories, versions, versionsSet } =
      viewer();
    histories.set(notes, {
      versions: [
        { rev: hash, path: notes, date: 3000, subject: 'gone', gone: true },
        { rev: otherHash, path: old, date: 1000, subject: 'one', gone: false },
      ],
      staged: false,
      changed: false,
    });
    versions.set(`${otherHash} ${old}`, copy);
    tabs.push({ id: '3', tool: 'viewer', root: notes });
    await tool.show(page, { id: '3', tool: 'viewer', root: notes });

    await send({ type: 'chooseVersion', tab: '3', rev: hash });
    await send({ type: 'chooseVersion', tab: '3', rev: 'index' });
    await send({ type: 'chooseVersion', tab: '3', rev: 'c'.repeat(40) });
    await send({ type: 'chooseVersion', tab: '3', rev: otherHash });
    await send({ type: 'chooseVersion', tab: '3' });
    assert.deepStrictEqual(versionsSet, [
      ['3', old, { rev: otherHash, file: notes }],
      ['3', notes, undefined],
    ]);
    assert.deepStrictEqual(page.of('show').slice(1), [
      { type: 'show', tab: '3', file: old, version: otherHash },
      { type: 'show', tab: '3', file: notes },
    ]);
  });

  test('opens the diff of the version shown, or of the file on disk, with its history, but of no tab the page does not show', async () => {
    const notes = path.join(opened, 'notes.txt');
    const old = path.join(opened, 'old.txt');
    const { tool, page, send, tabs, comparedHistories } = viewer();
    tabs.push(
      { id: '3', tool: 'viewer', root: notes },
      {
        id: '4',
        tool: 'viewer',
        root: old,
        version: { rev: otherHash, file: notes },
      },
    );
    await tool.show(page, { id: '3', tool: 'viewer', root: notes });
    await send({ type: 'compareVersions', tab: '3' });
    await send({ type: 'compareVersions', tab: '4' });
    await tool.show(page, {
      id: '4',
      tool: 'viewer',
      root: old,
      version: { rev: otherHash, file: notes },
    });
    await send({ type: 'compareVersions', tab: '4' });
    assert.deepStrictEqual(comparedHistories, [
      [notes, undefined],
      [notes, otherHash],
    ]);
  });

  test('names a tab of a version after its file and that version, by its short hash, drawn as a name, or as the version of the index, to tell it from the tab of the file on disk', () => {
    const notes = path.join(opened, 'notes.txt');
    const { tool } = viewer();
    const names = tool.names([
      versionOf(notes),
      { ...versionOf(notes), id: '4', version: { rev: 'index', file: notes } },
    ]);
    assert.deepStrictEqual(
      [names.get('3'), names.get('4')],
      [
        { name: 'notes.txt', folder: '0123456', folderNamed: true },
        { name: 'notes.txt', folder: strings.versions.staged },
      ],
    );
  });

  test('views a file edited in a viewer tab of its own, showing it once at the byte and in the encoding the editor gives, or goes to the tab viewing it already as it was, never to that of a version', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one\ntwo\n');
    const { tool, page, tabs, tabsOpened } = viewer();
    tabs.push(versionOf(notes));
    await tool.viewEdited(page, notes, { byte: 4, encoding: 'windows-1250' });
    assert.deepStrictEqual(tabsOpened, [['viewer', [notes], true]]);
    const viewing: Tab = { id: '5', tool: 'viewer', root: notes };
    tabs.push(viewing);
    await tool.show(page, viewing);
    await tool.show(page, viewing);
    await tool.viewEdited(page, notes, { byte: 8 });
    await tool.show(page, viewing);
    assert.deepStrictEqual(page.of('show'), [
      { type: 'show', tab: '5', file: notes, at: 4, encoding: 'windows-1250' },
      { type: 'show', tab: '5', file: notes },
      { type: 'show', tab: '5', file: notes },
    ]);
    assert.strictEqual(tabsOpened.length, 2);
  });

  test('serves a web image only for an open Markdown tab whose file references that exact URL, including BOM-less UTF-16, decoded URIs, and version copies', async () => {
    const readme = path.join(opened, 'README.md');
    const utf16 = path.join(opened, 'utf16.md');
    const versionCopy = path.join(opened, 'old-copy');
    const notes = path.join(opened, 'notes.txt');
    const badge = 'https://example.com/badge.png?a=1&b=2';
    const spaced = 'https://example.com/my%20logo.png';
    const mixed = [
      'https://example.com/badge/python-3.9%20%7C%203.10-blue',
      'https://example.com/badge/build-%E2%9C%93%20passing',
      'https://example.com/a_b.png',
      'https://xn--bcher-kva.example/x.png',
      'https://example.com/100%25.png',
      'https://img.shields.io/badge/a%5Bb%5D-blue',
      'https://img.shields.io/badge/node-%3E=24-blue',
      "https://example.com/O'Reilly.png",
      'https://example.com/img?filter%5Ba%5D=1',
    ];
    const utf16Badge = 'https://example.com/utf16.png';
    const versionBadge = 'https://example.com/old.png';
    const other = 'https://example.com/other.png';
    fs.writeFileSync(
      readme,
      [
        '# Demo',
        '<img src="https://example.com/badge.png?a=1&amp;b=2">',
        '![logo](<https://example.com/my logo.png>)',
        '![a](https://example.com/badge/python-3.9%20|%203.10-blue)',
        '![b](https://example.com/badge/build-✓%20passing)',
        '![c](https://example.com/a\\_b.png)',
        '![d](https://bücher.example/x.png)',
        '![e](https://example.com/100%.png)',
        '![f](https://img.shields.io/badge/a[b]-blue)',
        '![g](https://img.shields.io/badge/node->=24-blue)',
        "![h](https://example.com/O'Reilly.png)",
        '![i](https://example.com/img?filter[a]=1)',
        '[go](https://good.example/go?next=https%3A%2F%2Fattacker.example%2Fleak.png)',
        '[go2](https://good.example/go?next=https://attacker.example/raw.png)',
        '',
      ].join('\n'),
    );
    fs.writeFileSync(
      utf16,
      Buffer.from(`# UTF16\n![](${utf16Badge})\n`, 'utf16le'),
    );
    fs.writeFileSync(versionCopy, `# Old\n![](${versionBadge})\n`);
    fs.writeFileSync(notes, badge);
    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const fetched: string[] = [];
    const { tool, page, tabs, versions } = viewer({
      webReach: {
        lookup: () => Promise.resolve(['93.184.215.14']),
        fetchPage: (url) => {
          fetched.push(url);
          return Promise.resolve(
            new Response(png, { headers: { 'content-type': 'image/png' } }),
          );
        },
      },
    });
    versions.set(`${hash} ${readme}`, versionCopy);
    const versionTab: Tab = {
      id: '4',
      tool: 'viewer',
      root: readme,
      version: { rev: hash, file: readme },
    };
    tabs.push(
      { id: '1', tool: 'viewer', root: readme },
      { id: '2', tool: 'viewer', root: notes },
      { id: '3', tool: 'viewer', root: utf16 },
      versionTab,
    );
    await tool.show(page, versionTab);

    for (const url of [
      webImageUrl('99', badge),
      webImageUrl('2', badge),
      webImageUrl('1', other),
      webImageUrl('1', 'https://example.co'),
      webImageUrl('1', 'https://example.com/badge.png'),
      webImageUrl('1', 'https://example.com/my'),
      webImageUrl('1', 'https://example.com/badge/python-3.9'),
      webImageUrl('1', 'https://attacker.example/leak.png'),
      webImageUrl('1', 'https://attacker.example/raw.png'),
      webImageUrl('1', 'https://img.shields.io/badge/a%5Bb'),
      webImageUrl('4', badge),
    ]) {
      const denied = await tool.webImage(new URL(url, 'app://app'));
      assert.strictEqual(denied.status, 404, url);
    }
    assert.deepStrictEqual(fetched, []);

    for (const [tabId, address] of [
      ['1', badge],
      ['1', spaced],
      ...mixed.map((each) => ['1', each] as const),
      ['3', utf16Badge],
      ['4', versionBadge],
    ] as const) {
      const allowed = await tool.webImage(
        new URL(webImageUrl(tabId, address), 'app://app'),
      );
      assert.strictEqual(allowed.status, 200, address);
    }
    assert.deepStrictEqual(fetched, [
      badge,
      spaced,
      ...mixed,
      utf16Badge,
      versionBadge,
    ]);
  });

  test('sends a search from Alt+F7 to the viewer once when opening the file via viewFound', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'hello world');
    const { tool, page } = viewer();
    const search = {
      query: 'world',
      options: { ...plainSearch, caseSensitive: true },
    };

    await tool.viewFound(page, notes, search);
    await tool.show(page, { id: '3', tool: 'viewer', root: notes });
    await tool.show(page, { id: '3', tool: 'viewer', root: notes });

    assert.deepStrictEqual(page.of('show'), [
      { type: 'show', tab: '3', file: notes, search },
      { type: 'show', tab: '3', file: notes },
    ]);

    if (process.platform === 'win32') {
      const upper = notes.toUpperCase();
      await tool.viewFound(page, upper, search);
      await tool.show(page, { id: '3', tool: 'viewer', root: notes });
      assert.deepStrictEqual(page.of('show').at(-1), {
        type: 'show',
        tab: '3',
        file: notes,
        search,
      });
    }
  });

  test('asks git anew for the version shown on F2, as the staged one went on showing what was staged before', async () => {
    const notes = path.join(opened, 'notes.txt');
    const before = path.join(opened, 'before.txt');
    const after = path.join(opened, 'after.txt');
    fs.writeFileSync(notes, 'on disk');
    fs.writeFileSync(before, 'staged');
    fs.writeFileSync(after, 'staged again');
    const { tool, page, send, tabs, versions } = viewer();
    const staged: Tab = {
      id: '3',
      tool: 'viewer',
      root: notes,
      version: { rev: 'index', file: notes },
    };
    tabs.push(staged);
    versions.set(`index ${notes}`, before);
    await tool.show(page, staged);
    assert.strictEqual(page.of('viewing').at(-1)?.size, 6);
    versions.set(`index ${notes}`, after);
    await send({ type: 'refresh', tab: '3' });
    assert.strictEqual(page.of('viewing').at(-1)?.size, 12);
  });

  test('refreshes tabSize and versions on working-tree refresh and clears stale versions when Git history disappears', async () => {
    const notes = path.join(opened, 'notes.txt');
    const config = path.join(opened, '.editorconfig');
    fs.writeFileSync(notes, 'hello');
    const commitHash = 'b'.repeat(40);
    const { tool, page, send, tabs, histories, tabSizes } = viewer();
    tabSizes.set(notes, { size: 2, key: 'tab_width', file: config });
    histories.set(notes, {
      versions: [
        {
          rev: commitHash,
          path: notes,
          date: 1000,
          subject: 'init',
          gone: false,
        },
      ],
      staged: false,
      changed: false,
    });
    const working: Tab = { id: '3', tool: 'viewer', root: notes };
    tabs.push(working);
    await tool.show(page, working);
    assert.strictEqual(page.of('tabSize').at(-1)?.tabSize?.size, 2);
    assert.strictEqual(page.of('versions').at(-1)?.versions.length, 1);

    tabSizes.set(notes, { size: 8, key: 'tab_width', file: config });
    histories.delete(notes);
    await send({ type: 'refresh', tab: '3' });
    assert.strictEqual(page.of('tabSize').at(-1)?.tabSize?.size, 8);
    assert.deepStrictEqual(page.of('versions').at(-1)?.versions, []);
  });

  test('uses the current file path for editTabSizeSource on renamed versions and clears pending starts on quit', async () => {
    const current = path.join(opened, 'new.txt');
    const renamed = path.join(opened, 'old.txt');
    const copy = path.join(opened, 'copy.txt');
    const config = path.join(opened, '.editorconfig');
    fs.writeFileSync(current, 'now');
    fs.writeFileSync(copy, 'then');
    const renamedHash = 'c'.repeat(40);
    const { tool, page, send, tabs, versions, tabSizes, edited } = viewer();
    versions.set(`${renamedHash} ${renamed}`, copy);
    tabSizes.set(current, { size: 4, key: 'tab_width', file: config });
    const tab: Tab = {
      id: '3',
      tool: 'viewer',
      root: renamed,
      version: { rev: renamedHash, file: current },
    };
    tabs.push(tab);
    await tool.show(page, tab);
    await send({ type: 'editTabSizeSource', tab: '3' });
    assert.deepStrictEqual(edited, [{ file: config, at: { byte: 0 } }]);

    await tool.viewEdited(page, current, { byte: 2 });
    tool.quit();
    await tool.show(page, { id: '4', tool: 'viewer', root: current });
    assert.strictEqual(page.of('show').at(-1)?.at, undefined);
  });
});
