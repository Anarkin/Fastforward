import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import type { Tab } from '../../../../../shell/main/toolContract';
import {
  maxBytesAsked,
  maxBytesCopied,
  maxLineIndexBytes,
  maxTextCopied,
} from '../../../../../tools/viewer/shared/protocol';
import { maxColoredBytes } from '../../../../../components/syntax/shared/colorLimit';
import { plainOf } from '../../../../../lib/shared/sentences';
import { readBudgetBytes } from '../../../../../components/viewer/main/textRows';
import { sampledVersion } from '../../../../../lib/main/fileVersions';
import { pathParts } from '../../../../../lib/shared/pathParts';
import { waitFor } from '../../../../helpers/fixtures';
import { viewer, forged } from './viewerFixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Viewer tool viewing a file', () => {
  let opened: string;

  beforeEach(() => {
    opened = tempFolder('commander');
  });

  afterEach(() => removeFolder(opened));

  test('tells which parts of the path of a file viewed are hidden', async () => {
    const cache = path.join(opened, '.cache');
    fs.mkdirSync(cache);
    const notes = path.join(cache, '.notes.txt');
    fs.writeFileSync(notes, 'one');
    const { tool, page } = viewer();

    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: notes,
    });

    assert.deepStrictEqual(
      page.of('viewing').map((viewing) => viewing.hidden),
      [
        pathParts(notes).map(
          (part) => part.path === cache || part.path === notes,
        ),
      ],
    );
  });
  test('tells the tab width the .editorconfig of a file viewed asks for, and where it says so, or that it asks for none', async () => {
    const go = path.join(opened, 'main.go');
    const notes = path.join(opened, 'plain.txt');
    fs.writeFileSync(go, 'package main');
    fs.writeFileSync(notes, 'one');
    const { tool, page } = viewer();
    await tool.show(page, { id: '4', tool: 'viewer', root: go });
    await tool.show(page, { id: '5', tool: 'viewer', root: notes });
    await waitFor(
      () => Promise.resolve(page.of('tabSize').length === 2),
      'both tab widths told',
    );
    assert.deepStrictEqual(page.of('tabSize'), [
      {
        type: 'tabSize',
        tab: '4',
        tabSize: { size: 8, key: 'tab_width', file: '.editorconfig' },
      },
      { type: 'tabSize', tab: '5' },
    ]);
  });

  test('tells the size of a file viewed and reads its rows around a place, answering each request by its number', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'one\ntwo\nthree\nfour\n');
    const { tool, page, send } = viewer();
    const viewing: Tab = {
      id: '3',
      tool: 'viewer',
      root: notes,
    };
    await tool.show(page, viewing);
    assert.deepStrictEqual(page.of('viewing'), [
      {
        type: 'viewing',
        tab: '3',
        size: 19,
        version: await sampledVersion(
          notes,
          fs.statSync(notes, { bigint: true }),
        ),
        binary: false,
        hidden: pathParts(notes).map(() => false),
      },
    ]);

    await send({
      type: 'readRows',
      tab: '3',
      encoding: 'utf-8',
      request: 7,
      anchor: 9,
      exact: false,
      before: 1,
      after: 2,
      least: 0,
    });
    const answer = page.of('rows').at(-1);
    assert.deepStrictEqual(
      answer && [
        answer.request,
        answer.anchorIndex,
        answer.rows.map((row) => row.text),
      ],
      [7, 1, ['two', 'three', 'four']],
    );

    for (const bad of [
      { tab: '4' },
      { anchor: -1 },
      { before: 100_000 },
      { after: 1.5 },
      { least: -1 },
      { least: 0.5 },
    ]) {
      await send({
        type: 'readRows',
        tab: '3',
        encoding: 'utf-8',
        request: 8,
        anchor: 0,
        exact: true,
        before: 0,
        after: 1,
        least: 0,
        ...bad,
      });
    }
    await send(
      forged(
        '{ "type": "readRows", "tab": "3", "encoding": "ebcdic", "request": 8, "anchor": 0, "exact": true, "before": 0, "after": 1, "least": 0 }',
      ),
    );
    await send(
      forged(
        '{ "type": "readRows", "tab": "3", "encoding": "utf-8", "request": 8, "anchor": 0, "exact": true, "before": 0, "after": 1 }',
      ),
    );
    assert.strictEqual(page.of('rows').length, 1);
  });

  test('reads rows of a file viewed only until they hold half a megabyte each way once it has the rows the page asks for at least, as long lines kept whole could make a screen of rows megabytes', async () => {
    const longLines = path.join(opened, 'long lines.txt');
    const line = 'x'.repeat(60_000);
    fs.writeFileSync(longLines, `${line}\n`.repeat(30));
    const { tool, page, send } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: longLines,
    });

    for (const least of [2, 12]) {
      await send({
        type: 'readRows',
        tab: '3',
        encoding: 'utf-8',
        request: least,
        anchor: 0,
        exact: true,
        before: 0,
        after: 30,
        least,
      });
      assert.strictEqual(
        page.of('rows').at(-1)?.rows.length,
        Math.max(least, Math.ceil(readBudgetBytes / (line.length + 1))),
        String(least),
      );
    }

    const hugeLines = path.join(opened, 'huge-lines.txt');
    const sixtyFourK = 'x'.repeat(65_000);
    fs.writeFileSync(hugeLines, `${sixtyFourK}\n`.repeat(120));
    await tool.show(page, { id: '9', tool: 'viewer', root: hugeLines });
    await send({
      type: 'readRows',
      tab: '9',
      encoding: 'utf-8',
      request: 99,
      anchor: 0,
      exact: true,
      before: 0,
      after: 120,
      least: 120,
    });
    const cappedRows = page.of('rows').at(-1)?.rows ?? [];
    assert.ok(cappedRows.length > 0 && cappedRows.length < 120);
  });

  test('says the file viewed could not be read once it is deleted, rather than going on showing what it held', async () => {
    const notes = path.join(opened, 'vanishing.txt');
    fs.writeFileSync(notes, 'here');
    const { tool, page, change } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: notes,
    });
    fs.rmSync(notes);
    await change(notes);
    await new Promise((resolve) => setTimeout(resolve, 50));
    const told = page.of('viewing').at(-1);
    assert.strictEqual(told?.size, undefined);
    assert.match(plainOf(told?.error ?? ''), /vanishing\.txt/);
  });

  test('reads the rows and the whole text of a file viewed in the encoding asked for, the whole text with its byte order mark, from which the rows count their bytes, and tells of the encoding the mark names', async () => {
    const wide = path.join(opened, 'wide.txt');
    fs.writeFileSync(
      wide,
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from('one\ntwo\n', 'utf16le'),
      ]),
    );
    const { tool, page, send } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: wide,
    });
    assert.strictEqual(page.of('viewing').at(-1)?.detected, 'utf-16le');

    await send({
      type: 'readRows',
      tab: '3',
      encoding: 'utf-16le',
      request: 1,
      anchor: 0,
      exact: true,
      before: 0,
      after: 5,
      least: 0,
    });
    assert.deepStrictEqual(
      page
        .of('rows')
        .at(-1)
        ?.rows.map((row) => row.text),
      ['one', 'two'],
    );
    await send({
      type: 'readText',
      tab: '3',
      encoding: 'utf-16le',
      request: 2,
    });
    assert.strictEqual(page.of('text').at(-1)?.text, '﻿one\ntwo\n');
  });

  test('reads a UTF-16 file without a byte order mark as UTF-16 rather than as a binary one', async () => {
    const log = path.join(opened, 'pfro.log');
    fs.writeFileSync(log, Buffer.from('3/17/2026 PFRO Error', 'utf16le'));
    const { tool, page } = viewer();

    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: log,
    });

    assert.strictEqual(page.of('viewing').at(-1)?.detected, 'utf-16le');
  });

  test('reads a text file that is not UTF-8 in the code page of the system, and one that is as UTF-8', async () => {
    const legacy = path.join(opened, 'legacy.txt');
    const modern = path.join(opened, 'modern.txt');
    fs.writeFileSync(legacy, Buffer.from([0xe1, 0x72, 0x76, 0xed, 0x7a]));
    fs.writeFileSync(modern, 'árvíz');
    const { tool, page } = viewer();

    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: legacy,
    });
    assert.strictEqual(page.of('viewing').at(-1)?.detected, 'windows-1250');
    await tool.show(page, {
      id: '4',
      tool: 'viewer',
      root: modern,
    });
    assert.strictEqual(page.of('viewing').at(-1)?.detected, undefined);
    const trailingHigh = path.join(opened, 'cafe.txt');
    fs.writeFileSync(trailingHigh, Buffer.from([0x63, 0x61, 0x66, 0xe9]));
    await tool.show(page, {
      id: '5',
      tool: 'viewer',
      root: trailingHigh,
    });
    assert.strictEqual(page.of('viewing').at(-1)?.detected, 'windows-1250');
  });

  test('tells whether a file viewed is binary and sends the bytes asked for, answering each request by its number', async () => {
    const data = path.join(opened, 'data.bin');
    fs.writeFileSync(data, Buffer.from([1, 0, 2, 3, 4, 5]));
    const { tool, page, send } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: data,
    });
    assert.strictEqual(page.of('viewing').at(-1)?.binary, true);

    await send({
      type: 'readBytes',
      tab: '3',
      request: 9,
      start: 2,
      length: 16,
    });
    assert.deepStrictEqual(page.of('bytes'), [
      { type: 'bytes', tab: '3', request: 9, start: 2, data: [2, 3, 4, 5] },
    ]);

    for (const bad of [
      { tab: '4' },
      { start: -1 },
      { start: 0.5 },
      { length: maxBytesAsked + 1 },
    ]) {
      await send({
        type: 'readBytes',
        tab: '3',
        request: 10,
        start: 0,
        length: 16,
        ...bad,
      });
    }
    assert.strictEqual(page.of('bytes').length, 1);

    const viewingsBefore = page.of('viewing').length;
    await send({
      type: 'readBytes',
      tab: '3',
      request: 11,
      start: Number.MAX_SAFE_INTEGER,
      length: maxBytesAsked,
    });
    assert.strictEqual(page.of('viewing').length, viewingsBefore);
    assert.deepStrictEqual(page.of('bytes').at(-1), {
      type: 'bytes',
      tab: '3',
      request: 11,
      start: Number.MAX_SAFE_INTEGER,
      data: [],
    });
  });
  test('watches a file viewed once when its tab is shown again while it was still starting to view it, as the first watcher was left open until quitting', async () => {
    const twice = path.join(opened, 'twice.txt');
    fs.writeFileSync(twice, 'text');
    const { tool, page, watched } = viewer();
    const viewed = {
      id: '3',
      tool: 'viewer',
      root: twice,
    } as const;

    await Promise.all([tool.show(page, viewed), tool.show(page, viewed)]);

    assert.deepStrictEqual(watched(), [twice]);
    tool.hide(page);
    assert.deepStrictEqual(watched(), []);
  });

  test('says nothing of a file that could not be read once another tab is shown, as the page took it for the tab shown and left it blank', async () => {
    const shown = path.join(opened, 'shown.txt');
    fs.writeFileSync(shown, 'text');
    const { tool, page } = viewer();

    await Promise.all([
      tool.show(page, {
        id: '3',
        tool: 'viewer',
        root: path.join(opened, 'gone.txt'),
      }),
      tool.show(page, {
        id: '4',
        tool: 'viewer',
        root: shown,
      }),
    ]);

    assert.deepStrictEqual(
      page.of('viewing').map((message) => message.tab),
      ['4'],
    );
  });

  test('sends the whole text of a file viewed for its colors, only up to the size colored', async () => {
    const small = path.join(opened, 'small.ts');
    const large = path.join(opened, 'large.ts');
    fs.writeFileSync(small, 'const one = 1;');
    fs.writeFileSync(large, 'x'.repeat(maxColoredBytes + 1));
    const { tool, page, send } = viewer();

    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: small,
    });
    await send({ type: 'readText', tab: '3', encoding: 'utf-8', request: 4 });
    await send({ type: 'readText', tab: '5', encoding: 'utf-8', request: 5 });
    assert.deepStrictEqual(page.of('text'), [
      { type: 'text', tab: '3', request: 4, text: 'const one = 1;' },
    ]);

    await tool.show(page, {
      id: '6',
      tool: 'viewer',
      root: large,
    });
    await send({ type: 'readText', tab: '6', encoding: 'utf-8', request: 6 });
    assert.deepStrictEqual(page.of('text').at(-1), {
      type: 'text',
      tab: '6',
      request: 6,
      text: undefined,
    });
  });

  test('sends where every line of a file viewed starts, in the encoding asked for, with the size it found them in, only up to the size whose lines it finds, and nothing for a tab not shown', async () => {
    const small = path.join(opened, 'lines.txt');
    const large = path.join(opened, 'huge.log');
    fs.writeFileSync(small, 'one\r\ntwo\nthree');
    fs.writeFileSync(large, '');
    fs.truncateSync(large, maxLineIndexBytes + 1);
    const { tool, page, send } = viewer();

    await tool.show(page, { id: '3', tool: 'viewer', root: small });
    await send({
      type: 'readLineStarts',
      tab: '3',
      encoding: 'utf-8',
      request: 4,
    });
    await send({
      type: 'readLineStarts',
      tab: '5',
      encoding: 'utf-8',
      request: 5,
    });
    assert.deepStrictEqual(page.of('lineStarts'), [
      { type: 'lineStarts', tab: '3', request: 4, size: 14, starts: [0, 5, 9] },
    ]);

    await tool.show(page, { id: '6', tool: 'viewer', root: large });
    await send({
      type: 'readLineStarts',
      tab: '6',
      encoding: 'utf-8',
      request: 6,
    });
    assert.deepStrictEqual(page.of('lineStarts').at(-1), {
      type: 'lineStarts',
      tab: '6',
      request: 6,
      size: maxLineIndexBytes + 1,
      starts: undefined,
    });
  });

  test('tells the page when the file viewed changes, with its new size, and that one gone can’t be read', async () => {
    const grown = path.join(opened, 'grows.log');
    fs.writeFileSync(grown, 'a\n');
    const { tool, page, change } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: grown,
    });

    fs.appendFileSync(grown, 'b\n');
    await change(grown);
    await waitFor(
      () => page.of('viewing').at(-1)?.size === 4,
      'the new size to be told',
    );

    const gone = path.join(opened, 'gone.txt');
    await tool.show(page, {
      id: '4',
      tool: 'viewer',
      root: gone,
    });
    const told = page.of('viewing').at(-1);
    assert.deepStrictEqual(told && [told.tab, told.size], ['4', undefined]);
    assert.ok(told?.error);
  });

  test('tells the page a new version of the file viewed when it changes though its size does not, as an image or PDF of the same size kept showing the one before', async () => {
    const picture = path.join(opened, 'same.png');
    fs.writeFileSync(picture, 'one\n');
    const { tool, page, change } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: picture,
    });

    fs.writeFileSync(picture, 'two\n');
    const later = new Date(Date.now() + 10_000);
    fs.utimesSync(picture, later, later);
    await change(picture);
    await waitFor(
      () => page.of('viewing').length === 2,
      'the change to be told',
    );

    const [first, second] = page.of('viewing');
    assert.strictEqual(second?.size, first?.size);
    assert.notStrictEqual(second?.version, first?.version);
    assert.strictEqual(
      second?.version,
      await sampledVersion(picture, fs.statSync(picture, { bigint: true })),
    );
  });

  test('tells the page a new version of the file viewed when its bytes change though its size and dates do not, as on a FAT drive or a share whose files have no id', async () => {
    const picture = path.join(opened, 'alike.png');
    const sameDate = new Date('2026-01-02T03:04:05Z');
    fs.writeFileSync(picture, 'one\n');
    fs.utimesSync(picture, sameDate, sameDate);
    const { tool, page, change } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: picture,
    });

    fs.writeFileSync(picture, 'two\n');
    fs.utimesSync(picture, sameDate, sameDate);
    await change(picture);
    await waitFor(
      () => page.of('viewing').length === 2,
      'the change to be told',
    );

    const [first, second] = page.of('viewing');
    assert.strictEqual(second?.size, first?.size);
    assert.notStrictEqual(second?.version, first?.version);
  });

  test('reads the file viewed again on F2 or Ctrl+R, telling a new version though nothing its watcher sees changed, as a change in the middle of a file that kept its size and dates, on a FAT drive or a share, showed the old text until the tab was opened again', async () => {
    const big = path.join(opened, 'big.log');
    const sameDate = new Date('2026-01-02T03:04:05Z');
    const lines = Array.from(
      { length: 4000 },
      (_, row) => `row ${String(row).padStart(4, '0')} ${'.'.repeat(40)}`,
    );
    fs.writeFileSync(big, `${lines.join('\n')}\n`);
    fs.utimesSync(big, sameDate, sameDate);
    const { tool, page, send } = viewer();
    await tool.show(page, { id: '3', tool: 'viewer', root: big });
    const middle = (lines[0]?.length ?? 0) * 2000 + 2000;
    const rowAtMiddle = async (request: number) => {
      await send({
        type: 'readRows',
        tab: '3',
        encoding: 'utf-8',
        request,
        anchor: middle,
        exact: false,
        before: 0,
        after: 1,
        least: 0,
      });
      return page.of('rows').at(-1)?.rows[0]?.text;
    };
    assert.strictEqual(await rowAtMiddle(1), lines[2000]);

    const changed = lines.map((line, row) =>
      row === 2000 ? line.replace('row', 'ROW') : line,
    );
    fs.writeFileSync(big, `${changed.join('\n')}\n`);
    fs.utimesSync(big, sameDate, sameDate);
    await send({ type: 'refresh', tab: '4' });
    assert.strictEqual(page.of('viewing').length, 1);
    await send({ type: 'refresh', tab: '3' });
    await waitFor(
      () => page.of('viewing').length === 2,
      'the refresh to be told',
    );

    const [first, second] = page.of('viewing');
    assert.strictEqual(second?.size, first?.size);
    assert.notStrictEqual(second?.version, first?.version);
    assert.strictEqual(await rowAtMiddle(2), changed[2000]);
  });

  test('copies the whole file viewed on Ctrl+A then Ctrl+C, as its text without the byte order mark, as hex pairs or as the characters of its bytes, up to 50 MB of text and 16 MB of bytes, saying how large it is past that, as the page holds only the rows around the screen', async () => {
    const marked = path.join(opened, 'whole.txt');
    fs.writeFileSync(
      marked,
      Buffer.concat([Buffer.from([0xef, 0xbb, 0xbf]), Buffer.from('é\r\nb\n')]),
    );
    const { tool, page, send, clipboard, notices } = viewer();
    await tool.show(page, { id: '3', tool: 'viewer', root: marked });
    for (const as of ['text', 'hex', 'bytes'] as const) {
      await send({ type: 'copyWhole', tab: '3', as, encoding: 'utf-8' });
    }
    await send({ type: 'copyWhole', tab: '4', as: 'text', encoding: 'utf-8' });
    await send(
      forged('{"type":"copyWhole","tab":"3","as":"html","encoding":"utf-8"}'),
    );
    assert.deepStrictEqual(clipboard, [
      'é\r\nb\n',
      'EF BB BF C3 A9 0D 0A 62 0A',
      '¤¤¤¤¤¤¤b¤',
    ]);

    const large = path.join(opened, 'large.bin');
    fs.writeFileSync(large, '');
    fs.truncateSync(large, maxBytesCopied + 1);
    await tool.show(page, { id: '5', tool: 'viewer', root: large });
    await send({ type: 'copyWhole', tab: '5', as: 'hex', encoding: 'utf-8' });
    fs.truncateSync(large, maxTextCopied + 1);
    await tool.show(page, { id: '6', tool: 'viewer', root: large });
    await send({ type: 'copyWhole', tab: '6', as: 'text', encoding: 'utf-8' });
    assert.strictEqual(clipboard.length, 3);
    assert.deepStrictEqual(
      notices.map((notice) => plainOf(notice.message)),
      [
        'The file is too large to copy whole, 16.0 MB, past the 16 MB it copies at most as bytes.',
        'The file is too large to copy whole, 50.0 MB, past the 50 MB it copies at most as text.',
      ],
    );
  });

  test('says it could not read a file viewed that is gone or locked once it is copied whole, leaving the clipboard as it was, rather than failing with no word', async () => {
    const gone = path.join(opened, 'gone.txt');
    fs.writeFileSync(gone, 'text');
    const { tool, page, send, clipboard, notices } = viewer();
    await tool.show(page, { id: '7', tool: 'viewer', root: gone });
    fs.rmSync(gone);
    await send({ type: 'copyWhole', tab: '7', as: 'text', encoding: 'utf-8' });
    assert.deepStrictEqual(clipboard, []);
    assert.deepStrictEqual(
      notices.map((notice) => [
        notice.level,
        plainOf(notice.message).startsWith("Couldn't read"),
      ]),
      [['error', true]],
    );
  });

  test('re-detects binary and encoding when the viewed file changes on disk', async () => {
    const changing = path.join(opened, 'changing.dat');
    fs.writeFileSync(changing, 'plain utf-8 text\n');
    const { tool, page, change } = viewer();
    await tool.show(page, { id: '8', tool: 'viewer', root: changing });
    assert.strictEqual(page.of('viewing').at(-1)?.binary, false);
    assert.strictEqual(page.of('viewing').at(-1)?.detected, undefined);

    fs.writeFileSync(changing, Buffer.from([1, 0, 2, 3, 4, 5]));
    await change(changing);
    await waitFor(
      () => page.of('viewing').length === 2,
      'binary change to be told',
    );
    assert.strictEqual(page.of('viewing').at(-1)?.binary, true);
    assert.strictEqual(page.of('viewing').at(-1)?.detected, undefined);

    fs.writeFileSync(changing, Buffer.from([0xe1, 0x72, 0x76, 0xed, 0x7a]));
    await change(changing);
    await waitFor(
      () => page.of('viewing').length === 3,
      'codepage change to be told',
    );
    assert.strictEqual(page.of('viewing').at(-1)?.binary, false);
    assert.strictEqual(page.of('viewing').at(-1)?.detected, 'windows-1250');

    fs.writeFileSync(
      changing,
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from('wide\n', 'utf16le'),
      ]),
    );
    await change(changing);
    await waitFor(
      () => page.of('viewing').length === 4,
      'utf-16 change to be told',
    );
    assert.strictEqual(page.of('viewing').at(-1)?.detected, 'utf-16le');
  });

  test('reads a file that changed while it was read once more, ending with what it holds last', async () => {
    const raced = path.join(opened, 'raced.txt');
    fs.writeFileSync(raced, 'initial\n');
    const firstGate = Promise.withResolvers<void>();
    const firstEntered = Promise.withResolvers<void>();
    const { tool, page, change } = viewer({
      codePage: async () => {
        firstEntered.resolve();
        await firstGate.promise;
        return 'windows-1250';
      },
    });
    await tool.show(page, { id: '9', tool: 'viewer', root: raced });
    assert.strictEqual(page.of('viewing').at(-1)?.size, 8);

    fs.writeFileSync(raced, Buffer.from([0xe1, 0x72, 0x76, 0xed, 0x7a]));
    const first = change(raced);
    await firstEntered.promise;
    fs.writeFileSync(raced, 'newer-content-here\n');
    await change(raced);
    assert.strictEqual(page.of('viewing').length, 1);
    firstGate.resolve();
    await first;
    await waitFor(
      () => page.of('viewing').at(-1)?.size === 19,
      'the newer text to be told',
    );
    assert.strictEqual(page.of('viewing').at(-1)?.detected, undefined);
    assert.strictEqual(page.of('viewing').length, 3);
  });

  test('follows a file that could not be read when its tab opened, showing it once it is there or on F2, as its error stood until the tab was shown again', async () => {
    const late = path.join(opened, 'late.txt');
    const { tool, page, send, change, watched } = viewer();
    await tool.show(page, { id: '3', tool: 'viewer', root: late });
    assert.ok(page.of('viewing').at(-1)?.error);
    assert.deepStrictEqual(watched(), [late]);

    fs.writeFileSync(late, 'here\n');
    await change(late);
    await waitFor(
      () => page.of('viewing').at(-1)?.size === 5,
      'the file once it is there',
    );
    await send({
      type: 'readRows',
      tab: '3',
      encoding: 'utf-8',
      request: 1,
      anchor: 0,
      exact: true,
      before: 0,
      after: 1,
      least: 0,
    });
    assert.strictEqual(page.of('rows').at(-1)?.rows[0]?.text, 'here');

    const asked = path.join(opened, 'asked.txt');
    await tool.show(page, { id: '4', tool: 'viewer', root: asked });
    fs.writeFileSync(asked, 'there\n');
    await send({ type: 'refresh', tab: '4' });
    await waitFor(
      () => page.of('viewing').at(-1)?.size === 6,
      'the file read again on F2',
    );
    tool.hide(page);
    assert.deepStrictEqual(watched(), []);
  });

  test('tells a change made while a file was first read', async () => {
    const grown = path.join(opened, 'grown.log');
    fs.writeFileSync(grown, 'one\n');
    const reading = Promise.withResolvers<void>();
    const hold = Promise.withResolvers<void>();
    const { tool, page, change } = viewer({
      hiddenParts: async () => {
        reading.resolve();
        await hold.promise;
        return [];
      },
    });
    const showing = tool.show(page, { id: '3', tool: 'viewer', root: grown });
    await reading.promise;
    fs.appendFileSync(grown, 'two\n');
    await change(grown);
    hold.resolve();
    await showing;
    await waitFor(
      () => page.of('viewing').at(-1)?.size === 8,
      'the change made meanwhile',
    );
  });
});
