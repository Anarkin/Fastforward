import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { paintedImageRoute } from '../../../../../tools/paint/shared/images';
import { blankBytes, blankOf, harness, pngBytes } from './paintToolFixtures';

suite('PaintTool new tabs', () => {
  test('opens a new tab on a blank image named by the date and time, marked unsaved as a capture is until saved into saveFolder, deferring its size until the page measures the stage room left by bars and handles', async () => {
    const saveFolder = path.resolve('/downloads');
    const h = harness({ saveFolder });

    await h.tool.newTab(h.page);
    const tab = h.tabs()[0];
    assert.ok(tab !== undefined);
    assert.strictEqual(tab.root, undefined);
    assert.strictEqual(h.tool.unsaved.has(tab), true);
    assert.deepStrictEqual(h.tool.names(h.tabs()).get(tab.id), {
      name: '2026-01-12--19-57-52.png',
      unsaved: true,
    });
    assert.strictEqual(h.tool.pathOf(tab), saveFolder);
    const file = path.join(saveFolder, '2026-01-12--19-57-52.png');
    assert.deepStrictEqual(
      h.sent.find((each) => each.type === 'show'),
      { type: 'show', tab: tab.id, file, unsaved: true, unsized: true },
    );
    const paintings = () =>
      h.sent.filter((each) => each.type === 'painting').length;
    assert.strictEqual(paintings(), 0);

    const size = { width: 801, height: 603 };
    await h.tool.receive(h.page, { type: 'sizeBlank', tab: tab.id, ...size });
    assert.strictEqual(paintings(), 1);
    const painting = h.sent.at(-1);
    assert.ok(painting?.type === 'painting');
    assert.strictEqual(painting.unsaved, true);
    await h.tool.receive(h.page, {
      type: 'sizeBlank',
      tab: tab.id,
      width: 5,
      height: 5,
    });
    assert.strictEqual(paintings(), 1);
    h.tool.hide(h.page);
    await h.tool.show(h.page, tab);
    assert.deepStrictEqual(
      h.sent.findLast((each) => each.type === 'show'),
      {
        type: 'show',
        tab: tab.id,
        file,
        unsaved: true,
      },
    );
    const served = await h.tool.image(
      new URL(`app://app${paintedImageRoute}?tab=${tab.id}&v=0`),
    );
    assert.deepStrictEqual(
      new Uint8Array(await served.arrayBuffer()),
      blankOf(size),
    );

    await h.tool.receive(h.page, { type: 'save', tab: tab.id, revision: 0 });
    assert.deepStrictEqual(h.saved.get(file), blankOf(size));
    assert.strictEqual(h.tabs()[0]?.root, file);
    assert.strictEqual(h.tool.unsaved.has(tab), false);
  });

  test('saves a new image closed before its page told a size on a blank image of the size of the main screen, and takes no size for a capture', async () => {
    const saveFolder = path.resolve('/downloads');
    const h = harness({ saveFolder });
    await h.tool.newTab(h.page);
    const blank = h.tabs()[0];
    assert.ok(blank !== undefined);
    assert.strictEqual(await h.tool.unsaved.save(h.page, blank), true);
    assert.deepStrictEqual(
      h.saved.get(path.join(saveFolder, '2026-01-12--19-57-52.png')),
      blankBytes,
    );

    await h.tool.openCapture(pngBytes);
    const capture = h.tabs()[1];
    assert.ok(capture !== undefined);
    await h.tool.receive(h.page, {
      type: 'sizeBlank',
      tab: capture.id,
      width: 10,
      height: 10,
    });
    const served = await h.tool.image(
      new URL(`app://app${paintedImageRoute}?tab=${capture.id}&v=0`),
    );
    assert.deepStrictEqual(
      new Uint8Array(await served.arrayBuffer()),
      pngBytes,
    );
  });

  test('saves a new image that was only resized into saveFolder as rendered, not as the blank image it opened on', async () => {
    const saveFolder = path.resolve('/downloads');
    const h = harness({ saveFolder });
    await h.tool.newTab(h.page);
    const tab = h.tabs()[0];
    assert.ok(tab !== undefined);
    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tab.id,
      objects: [],
      canvas: { x: 0, y: 0, width: 30, height: 20, background: '#111111' },
      revision: 1,
    });
    const rendered = new Uint8Array([...pngBytes, 7]);
    await h.tool.receive(h.page, {
      type: 'save',
      tab: tab.id,
      bytes: rendered,
      revision: 1,
    });
    assert.deepStrictEqual(
      h.saved.get(path.join(saveFolder, '2026-01-12--19-57-52.png')),
      rendered,
    );
    assert.strictEqual(h.tool.unsaved.has(tab), false);
  });
});
