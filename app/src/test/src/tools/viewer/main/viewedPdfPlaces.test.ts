import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import type { Tab } from '../../../../../shell/main/toolContract';
import { viewer, forged, ViewerPage } from './viewerFixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Viewer tool remembering the place in a PDF viewed', () => {
  let opened: string;

  beforeEach(() => {
    opened = tempFolder('commander');
  });

  afterEach(() => removeFolder(opened));

  test('remembers the place in a PDF viewed by its ID, and tells it again once asked, checking what the page sends', async () => {
    const book = path.join(opened, 'book.pdf');
    fs.writeFileSync(book, '%PDF-1.7');
    const { tool, page, send } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: book,
    });
    const place = {
      page: 12,
      left: 0,
      top: 400,
    } as const;

    await send({
      type: 'savePdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      place,
    });
    await send({
      type: 'readPdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      request: 4,
    });
    await send({
      type: 'readPdfPlace',
      tab: '3',
      fingerprint: 'cd34',
      request: 5,
    });

    assert.deepStrictEqual(page.of('pdfPlace'), [
      { type: 'pdfPlace', tab: '3', request: 4, place },
      { type: 'pdfPlace', tab: '3', request: 5 },
    ]);
    for (const bad of [
      { tab: '4' },
      { fingerprint: '../places' },
      { place: { ...place, page: 0 } },
    ]) {
      await send({
        type: 'savePdfPlace',
        tab: '3',
        fingerprint: 'ab12',
        place: { ...place, page: 99 },
        ...bad,
      });
    }
    await send(
      forged(
        '{ "type": "savePdfPlace", "tab": "3", "fingerprint": "ab12", "place": "page=99" }',
      ),
    );
    await send({
      type: 'readPdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      request: 6,
    });
    assert.deepStrictEqual(page.of('pdfPlace').at(-1), {
      type: 'pdfPlace',
      tab: '3',
      request: 6,
      place,
    });
  });

  test('remembers the last place in a PDF the page sends as its viewer closes, for the file that tab viewed', async () => {
    const book = path.join(opened, 'book.pdf');
    fs.writeFileSync(book, '%PDF-1.7');
    const { tool, page, send } = viewer();
    const viewed: Tab = {
      id: '3',
      tool: 'viewer',
      root: book,
    };
    await tool.show(page, viewed);
    const place = { page: 40, left: 0, top: 0 } as const;

    tool.closed(page, viewed);
    await send({
      type: 'savePdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      place,
    });
    await send({
      type: 'savePdfPlace',
      tab: '9',
      fingerprint: 'ab12',
      place: { ...place, page: 2 },
    });
    await tool.show(page, { ...viewed, id: '4' });
    await send({
      type: 'readPdfPlace',
      tab: '4',
      fingerprint: 'ab12',
      request: 5,
    });

    assert.deepStrictEqual(page.of('pdfPlace').at(-1), {
      type: 'pdfPlace',
      tab: '4',
      request: 5,
      place,
    });
  });

  test('remembers no place for a file viewed that is not a PDF', async () => {
    const notes = path.join(opened, 'notes.txt');
    fs.writeFileSync(notes, 'text');
    const { tool, page, send } = viewer();
    await tool.show(page, {
      id: '3',
      tool: 'viewer',
      root: notes,
    });

    await send({
      type: 'savePdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      place: { page: 2, left: 0, top: 0 },
    });
    await send({
      type: 'readPdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      request: 4,
    });

    assert.deepStrictEqual(page.of('pdfPlace'), []);
  });

  test('bounds closed PDF tab entries so closing many PDF tabs does not leak memory indefinitely', async () => {
    const book = path.join(opened, 'book.pdf');
    fs.writeFileSync(book, '%PDF-1.7');
    const { tool, page, send } = viewer();
    for (let index = 0; index < 80; index++) {
      const viewed: Tab = { id: `tab-${index}`, tool: 'viewer', root: book };
      await tool.show(page, viewed);
      tool.closed(page, viewed);
    }

    await send({
      type: 'savePdfPlace',
      tab: 'tab-0',
      fingerprint: 'ab00',
      place: { page: 5, left: 0, top: 0 },
    });
    await send({
      type: 'savePdfPlace',
      tab: 'tab-79',
      fingerprint: 'ab79',
      place: { page: 9, left: 0, top: 0 },
    });
    await tool.show(page, { id: 'check', tool: 'viewer', root: book });
    await send({
      type: 'readPdfPlace',
      tab: 'check',
      fingerprint: 'ab00',
      request: 1,
    });
    await send({
      type: 'readPdfPlace',
      tab: 'check',
      fingerprint: 'ab79',
      request: 2,
    });

    assert.deepStrictEqual(page.of('pdfPlace'), [
      { type: 'pdfPlace', tab: 'check', request: 1 },
      {
        type: 'pdfPlace',
        tab: 'check',
        request: 2,
        place: { page: 9, left: 0, top: 0 },
      },
    ]);
  });

  test('ignores savePdfPlace from another window and pins a viewed PDF tab to a single fingerprint', async () => {
    const book = path.join(opened, 'book.pdf');
    fs.writeFileSync(book, '%PDF-1.7');
    const { tool, page, send } = viewer();
    const otherPage = new ViewerPage();
    await tool.show(page, { id: '3', tool: 'viewer', root: book });
    const first = { page: 7, left: 0, top: 10 } as const;
    const spoofed = { page: 99, left: 0, top: 0 } as const;

    await tool.receive(otherPage, {
      type: 'savePdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      place: spoofed,
    });
    await send({
      type: 'savePdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      place: first,
    });
    await send({
      type: 'savePdfPlace',
      tab: '3',
      fingerprint: 'cd34',
      place: spoofed,
    });

    await send({
      type: 'readPdfPlace',
      tab: '3',
      fingerprint: 'ab12',
      request: 1,
    });
    await send({
      type: 'readPdfPlace',
      tab: '3',
      fingerprint: 'cd34',
      request: 2,
    });

    assert.deepStrictEqual(page.of('pdfPlace'), [
      { type: 'pdfPlace', tab: '3', request: 1, place: first },
      { type: 'pdfPlace', tab: '3', request: 2 },
    ]);
  });
});
