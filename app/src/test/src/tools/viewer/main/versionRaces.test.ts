import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import type { Tab } from '../../../../../shell/main/toolContract';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { viewer } from './viewerFixtures';
import { viewedFileUrl } from '../../../../../tools/viewer/shared/files';
import { webImageUrl } from '../../../../../tools/viewer/shared/webImages';

const hash = '0123456789abcdef0123456789abcdef01234567';
const otherHash = 'fedcba9876543210fedcba9876543210fedcba98';

const versionOf = (root: string): Tab => ({
  id: '3',
  tool: 'viewer',
  root,
  version: { rev: hash, file: root },
});

suite('Viewer tool version races', () => {
  let opened: string;

  beforeEach(() => {
    opened = tempFolder('viewer-races');
  });

  afterEach(() => removeFolder(opened));

  test('ignores a stale version copy that settles after switching to another version, switching to disk, or closing the tab', async () => {
    const copy = path.join(opened, 'copies', 'logo.png');
    fs.mkdirSync(path.dirname(copy));
    fs.writeFileSync(copy, 'old pixels');
    const logo = path.join(opened, 'logo.png');
    fs.writeFileSync(logo, 'new pixels');
    const { tool, page, tabs, versions, copying } = viewer();
    versions.set(`${hash} ${logo}`, copy);

    const switchHold = Promise.withResolvers<void>();
    copying.until = switchHold.promise;
    const revOne = versionOf(logo);
    tabs.push(revOne);
    const showingRevOne = tool.show(page, revOne);

    const revMissing: Tab = {
      id: '3',
      tool: 'viewer',
      root: logo,
      version: { rev: otherHash, file: logo },
    };
    copying.until = undefined;
    tabs.splice(0, tabs.length, revMissing);
    await tool.show(page, revMissing);
    switchHold.resolve();
    await showingRevOne;

    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('3', logo)}`), null))
        .status,
      404,
    );

    const recheckHold = Promise.withResolvers<void>();
    copying.until = recheckHold.promise;
    tabs.splice(0, tabs.length, revOne);
    const showingAgain = tool.show(page, revOne);
    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('3', logo)}`), null))
        .status,
      404,
    );
    recheckHold.resolve();
    await showingAgain;
    assert.strictEqual(
      await (
        await tool.file(new URL(`app://app${viewedFileUrl('3', logo)}`), null)
      ).text(),
      'old pixels',
    );

    const closedHold = Promise.withResolvers<void>();
    copying.until = closedHold.promise;
    const closedVersion: Tab = {
      id: '5',
      tool: 'viewer',
      root: logo,
      version: { rev: hash, file: logo },
    };
    tabs.push(closedVersion);
    const showingClosed = tool.show(page, closedVersion);
    tool.closed(page, closedVersion);
    closedHold.resolve();
    await showingClosed;
    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('5', logo)}`), null))
        .status,
      404,
    );
  });

  test('keeps serving an already-loaded versioned image, PDF, or Markdown web image while re-show is in flight, and clears it if the version becomes missing', async () => {
    const copiesDir = path.join(opened, 'copies');
    fs.mkdirSync(copiesDir);
    const logo = path.join(opened, 'logo.png');
    const logoCopy = path.join(copiesDir, 'logo.png');
    const book = path.join(opened, 'book.pdf');
    const bookCopy = path.join(copiesDir, 'book.pdf');
    const readme = path.join(opened, 'README.md');
    const readmeCopy = path.join(copiesDir, 'README.md');
    const badge = 'https://example.com/v1.png';
    fs.writeFileSync(logo, 'disk pixels');
    fs.writeFileSync(logoCopy, 'v1 pixels');
    fs.writeFileSync(book, '%PDF disk');
    fs.writeFileSync(bookCopy, '%PDF v1');
    fs.writeFileSync(readme, '# Disk\n');
    fs.writeFileSync(readmeCopy, `![v1](${badge})\n`);

    const png = new Uint8Array([0x89, 0x50, 0x4e, 0x47]);
    const { tool, page, tabs, versions, copying } = viewer({
      webReach: {
        lookup: () => Promise.resolve(['93.184.215.14']),
        fetchPage: () =>
          Promise.resolve(
            new Response(png, { headers: { 'content-type': 'image/png' } }),
          ),
      },
    });
    const logoTab: Tab = {
      id: '10',
      tool: 'viewer',
      root: logo,
      version: { rev: 'index', file: logo },
    };
    const bookTab: Tab = {
      id: '11',
      tool: 'viewer',
      root: book,
      version: { rev: 'index', file: book },
    };
    const mdTab: Tab = {
      id: '12',
      tool: 'viewer',
      root: readme,
      version: { rev: 'index', file: readme },
    };
    const otherTab: Tab = { id: '13', tool: 'viewer', root: logo };
    versions.set(`index ${logo}`, logoCopy);
    versions.set(`index ${book}`, bookCopy);
    versions.set(`index ${readme}`, readmeCopy);
    tabs.push(logoTab, bookTab, mdTab, otherTab);

    await tool.show(page, logoTab);
    await tool.show(page, bookTab);
    await tool.show(page, mdTab);
    await tool.show(page, otherTab);

    const logoHold = Promise.withResolvers<void>();
    copying.until = logoHold.promise;
    const reshowLogo = tool.show(page, logoTab);
    const servedLogo = await tool.file(
      new URL(`app://app${viewedFileUrl('10', logo)}`),
      null,
    );
    assert.strictEqual(servedLogo.status, 200);
    assert.strictEqual(await servedLogo.text(), 'v1 pixels');
    copying.until = undefined;
    await tool.show(page, otherTab);
    logoHold.resolve();
    await reshowLogo;
    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('10', logo)}`), null))
        .status,
      200,
    );

    const bookHold = Promise.withResolvers<void>();
    copying.until = bookHold.promise;
    const reshowBook = tool.show(page, bookTab);
    const servedBook = await tool.file(
      new URL(`app://app${viewedFileUrl('11', book)}`),
      null,
    );
    assert.strictEqual(servedBook.status, 200);
    assert.strictEqual(await servedBook.text(), '%PDF v1');
    bookHold.resolve();
    await reshowBook;

    const mdHold = Promise.withResolvers<void>();
    copying.until = mdHold.promise;
    const reshowMd = tool.show(page, mdTab);
    assert.strictEqual(
      (await tool.webImage(new URL(webImageUrl('12', badge), 'app://app')))
        .status,
      200,
    );
    versions.delete(`index ${readme}`);
    mdHold.resolve();
    await reshowMd;
    assert.strictEqual(
      (await tool.webImage(new URL(webImageUrl('12', badge), 'app://app')))
        .status,
      404,
    );
  });

  test('drops a stale missing-version error when the same tab switched back to the file on disk before versionCopy settled', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'new');
    const { tool, page, tabs, copying } = viewer();
    const { promise: held, resolve: release } = Promise.withResolvers<void>();
    copying.until = held;
    tabs.push(versionOf(notes));
    const showingMissing = tool.show(page, versionOf(notes));
    const onDisk: Tab = { id: '3', tool: 'viewer', root: notes };
    tabs.splice(0, tabs.length, onDisk);
    await tool.show(page, onDisk);
    release();
    await showingMissing;

    assert.deepStrictEqual(
      page.of('viewing').map(({ size, error }) => ({ size, error })),
      [{ size: 3, error: undefined }],
    );
  });

  test('never serves a prior version copy, on-disk file, non-canonical alias, or sibling image for a missing or versioned image tab', async () => {
    const copiesDir = path.join(opened, 'copies');
    fs.mkdirSync(copiesDir);
    const copy = path.join(copiesDir, 'logo.png');
    fs.writeFileSync(copy, 'old pixels');
    const logo = path.join(opened, 'logo.png');
    fs.writeFileSync(logo, 'new pixels');
    const sibling = path.join(opened, 'sibling.png');
    fs.writeFileSync(sibling, 'sibling pixels');
    const readme = path.join(opened, 'README.md');
    const readmeCopy = path.join(copiesDir, 'README.md');
    const diskBadge = 'https://example.com/on-disk.png';
    const oldBadge = 'https://example.com/old-version.png';
    fs.writeFileSync(readme, `![disk](${diskBadge})\n`);
    fs.writeFileSync(readmeCopy, `![old](${oldBadge})\n`);
    const fetched: string[] = [];
    const { tool, page, tabs, versions } = viewer({
      webReach: {
        lookup: () => Promise.resolve(['93.184.215.14']),
        fetchPage: (url) => {
          fetched.push(url);
          return Promise.resolve(
            new Response(new Uint8Array([0x89, 0x50, 0x4e, 0x47]), {
              headers: { 'content-type': 'image/png' },
            }),
          );
        },
      },
    });
    versions.set(`${hash} ${logo}`, copy);
    versions.set(`${hash} ${readme}`, readmeCopy);
    tabs.push(versionOf(logo));
    await tool.show(page, versionOf(logo));

    const alias = `${opened}${path.sep}.${path.sep}logo.png`;
    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('3', alias)}`), null))
        .status,
      404,
    );

    const missingVersion: Tab = {
      id: '3',
      tool: 'viewer',
      root: logo,
      version: { rev: otherHash, file: logo },
    };
    tabs.splice(0, tabs.length, missingVersion);
    await tool.show(page, missingVersion);

    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('3', logo)}`), null))
        .status,
      404,
    );
    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('3', alias)}`), null))
        .status,
      404,
    );

    const loadedMarkdown: Tab = {
      id: '4',
      tool: 'viewer',
      root: readme,
      version: { rev: hash, file: readme },
    };
    tabs.push(loadedMarkdown);
    await tool.show(page, loadedMarkdown);
    assert.strictEqual(
      (await tool.webImage(new URL(webImageUrl('4', oldBadge), 'app://app')))
        .status,
      200,
    );

    const missingMarkdown: Tab = {
      id: '4',
      tool: 'viewer',
      root: readme,
      version: { rev: otherHash, file: readme },
    };
    tabs.splice(tabs.indexOf(loadedMarkdown), 1, missingMarkdown);
    await tool.show(page, missingMarkdown);
    assert.strictEqual(
      (await tool.webImage(new URL(webImageUrl('4', oldBadge), 'app://app')))
        .status,
      404,
    );
    assert.strictEqual(
      (await tool.webImage(new URL(webImageUrl('4', diskBadge), 'app://app')))
        .status,
      404,
    );
    assert.strictEqual(
      (
        await tool.file(
          new URL(`app://app${viewedFileUrl('4', sibling)}`),
          null,
        )
      ).status,
      404,
    );
    assert.deepStrictEqual(fetched, [oldBadge]);
  });

  test('ignores stale fileHistory completions after a tab closes or switches to a different version, and clears cached state on quit', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one');
    const old = path.join(opened, 'old.txt');
    const copy = path.join(opened, 'copy.txt');
    fs.writeFileSync(copy, 'old');
    const logo = path.join(opened, 'logo.png');
    const logoCopy = path.join(opened, 'logo-copy.png');
    fs.writeFileSync(logo, 'disk');
    fs.writeFileSync(logoCopy, 'old');
    const {
      tool,
      page,
      send,
      tabs,
      histories,
      versions,
      versionsSet,
      historyLoading,
    } = viewer();
    const staleHistory = {
      versions: [
        { rev: hash, path: notes, date: 2000, subject: 'stale', gone: false },
      ],
      staged: false,
      changed: false,
    };
    const freshHistory = {
      versions: [
        {
          rev: otherHash,
          path: old,
          date: 1000,
          subject: 'fresh',
          gone: false,
        },
      ],
      staged: false,
      changed: false,
    };
    versions.set(`${otherHash} ${old}`, copy);
    versions.set(`${hash} ${logo}`, logoCopy);
    histories.set(notes, staleHistory);

    const closedHold = Promise.withResolvers<void>();
    const closedAsked = Promise.withResolvers<void>();
    historyLoading.until = closedHold.promise;
    historyLoading.asked = () => closedAsked.resolve();
    const closedTab: Tab = { id: '3', tool: 'viewer', root: notes };
    tabs.push(closedTab);
    const showingClosed = tool.show(page, closedTab);
    await closedAsked.promise;
    tool.closed(page, closedTab);
    tabs.length = 0;
    closedHold.resolve();
    await showingClosed;
    assert.deepStrictEqual(page.of('versions'), []);

    const reopenHold = Promise.withResolvers<void>();
    const reopenAsked = Promise.withResolvers<void>();
    historyLoading.until = reopenHold.promise;
    historyLoading.asked = () => reopenAsked.resolve();
    tabs.push(closedTab);
    const showingReopened = tool.show(page, closedTab);
    await reopenAsked.promise;
    await send({ type: 'chooseVersion', tab: '3', rev: hash });
    assert.deepStrictEqual(versionsSet, []);
    tool.closed(page, closedTab);
    tabs.length = 0;
    reopenHold.resolve();
    await showingReopened;

    const staleHold = Promise.withResolvers<void>();
    const staleAsked = Promise.withResolvers<void>();
    historyLoading.until = staleHold.promise;
    historyLoading.asked = () => staleAsked.resolve();
    const tab: Tab = { id: '4', tool: 'viewer', root: notes };
    tabs.push(tab);
    const showingStale = tool.show(page, tab);
    await staleAsked.promise;

    historyLoading.until = undefined;
    historyLoading.asked = undefined;
    histories.set(notes, freshHistory);
    await tool.show(page, tab);

    staleHold.resolve();
    await showingStale;

    assert.deepStrictEqual(page.of('versions'), [
      { type: 'versions', tab: '4', ...freshHistory, onDisk: true },
    ]);
    await send({ type: 'chooseVersion', tab: '4', rev: hash });
    assert.deepStrictEqual(versionsSet, []);
    await send({ type: 'chooseVersion', tab: '4', rev: otherHash });
    assert.deepStrictEqual(versionsSet, [
      ['4', old, { rev: otherHash, file: notes }],
    ]);

    const versionLogo: Tab = {
      id: '6',
      tool: 'viewer',
      root: logo,
      version: { rev: hash, file: logo },
    };
    tabs.push(versionLogo);
    await tool.show(page, versionLogo);
    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('6', logo)}`), null))
        .status,
      200,
    );
    tool.quit();
    assert.strictEqual(
      (await tool.file(new URL(`app://app${viewedFileUrl('6', logo)}`), null))
        .status,
      404,
    );
    const afterQuitHold = Promise.withResolvers<void>();
    const afterQuitAsked = Promise.withResolvers<void>();
    historyLoading.until = afterQuitHold.promise;
    historyLoading.asked = () => afterQuitAsked.resolve();
    const afterQuitShow = tool.show(page, tab);
    await afterQuitAsked.promise;
    await send({ type: 'chooseVersion', tab: '4', rev: otherHash });
    assert.strictEqual(versionsSet.length, 1);
    tool.closed(page, tab);
    afterQuitHold.resolve();
    await afterQuitShow;
  });
});
