import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { maxColoredBytes } from '../../../../../components/syntax/shared/colorLimit';
import {
  maxBytesCopied,
  maxLineIndexBytes,
} from '../../../../../tools/viewer/shared/protocol';
import { wholeCopy } from '../../../../../components/viewer/main/wholeCopies';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { viewer } from './viewerFixtures';

suite('Viewer live file limits and UTF-16 inspection', () => {
  let opened: string;

  beforeEach(() => {
    opened = tempFolder('viewer-limits');
  });

  afterEach(() => removeFolder(opened));

  test('reports binary: false for UTF-16 files with or without a BOM', async () => {
    const bom = path.join(opened, 'bom.txt');
    const bomless = path.join(opened, 'bomless.txt');
    fs.writeFileSync(
      bom,
      Buffer.concat([
        Buffer.from([0xff, 0xfe]),
        Buffer.from('hello\n', 'utf16le'),
      ]),
    );
    fs.writeFileSync(bomless, Buffer.from('hello world\n', 'utf16le'));
    const { tool, page } = viewer();

    await tool.show(page, { id: '1', tool: 'viewer', root: bom });
    assert.strictEqual(page.of('viewing').at(-1)?.binary, false);
    assert.strictEqual(page.of('viewing').at(-1)?.detected, 'utf-16le');

    await tool.show(page, { id: '2', tool: 'viewer', root: bomless });
    assert.strictEqual(page.of('viewing').at(-1)?.binary, false);
    assert.strictEqual(page.of('viewing').at(-1)?.detected, 'utf-16le');
  });

  test('enforces live disk size caps on readText, readLineStarts, and wholeCopy when a file grows after initial inspection', async () => {
    const grown = path.join(opened, 'grown.txt');
    fs.writeFileSync(grown, 'small\n');
    const { tool, page, send } = viewer();
    await tool.show(page, { id: '3', tool: 'viewer', root: grown });

    fs.truncateSync(grown, maxColoredBytes + 1024);
    await send({ type: 'readText', tab: '3', encoding: 'utf-8', request: 1 });
    assert.deepStrictEqual(page.of('text').at(-1), {
      type: 'text',
      tab: '3',
      request: 1,
      text: undefined,
    });

    fs.truncateSync(grown, maxBytesCopied + 1024);
    const copied = await wholeCopy(grown, 6, 'bytes', 'utf-8');
    assert.strictEqual(copied.kind, 'tooLarge');

    fs.truncateSync(grown, maxLineIndexBytes + 1024);
    await send({
      type: 'readLineStarts',
      tab: '3',
      encoding: 'utf-8',
      request: 2,
    });
    assert.strictEqual(page.of('lineStarts').at(-1)?.starts, undefined);
  });
});
