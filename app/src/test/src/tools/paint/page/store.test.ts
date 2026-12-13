import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type {
  BoxObject,
  PencilObject,
} from '../../../../../tools/paint/shared/objects';
import type { PaintToHost } from '../../../../../tools/paint/shared/protocol';
import {
  createPaintStore,
  currentTabObjects,
  isCurrentTabDirty,
} from '../../../../../tools/paint/page/store';

function openTab(post: (msg: PaintToHost) => void) {
  const store = createPaintStore(post);
  store.getState().receive({
    type: 'show',
    tab: 't1',
    file: '/photos/a.png',
  });
  store.getState().receive({
    type: 'painting',
    tab: 't1',
    file: '/photos/a.png',
    size: 100,
    version: 'v1:0',
    objects: [],
    revision: 0,
    savedRevision: 0,
  });
  store.getState().keepDimensions('t1', { width: 200, height: 150 });
  return store;
}

const sampleRect: BoxObject = {
  id: 'b1',
  type: 'box',
  color: '#ff0000',
  borderWidth: 3,
  x: 10,
  y: 20,
  width: 60,
  height: 40,
  text: '',
  font: 'sans',
  fontSizeEm: 2,
};

const samplePencil: PencilObject = {
  id: 'p1',
  type: 'pencil',
  color: '#00ff00',
  width: 2,
  x: 5,
  y: 5,
  points: [
    { x: 0, y: 0 },
    { x: 10, y: 10 },
  ],
};

suite('Paint page store editing and undo/redo', () => {
  test('tracks edits, recoloring, nudging, copy/paste, delete, undo/redo, and dirty revision across saves', () => {
    const posted: PaintToHost[] = [];
    const store = openTab((msg) => posted.push(msg));

    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
    store.getState().addObject(sampleRect);
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);
    assert.strictEqual(currentTabObjects(store.getState()).length, 1);
    assert.strictEqual(posted.at(-1)?.type, 'syncObjects');

    store.getState().setColor('#0000ff');
    const recolored = currentTabObjects(store.getState())[0];
    assert.ok(recolored !== undefined && recolored.type !== 'image');
    assert.strictEqual(recolored.color, '#0000ff');

    const countBeforeNoOp = posted.length;
    store.getState().setColor('#0000ff');
    assert.strictEqual(posted.length, countBeforeNoOp);

    store.getState().setStrokeWidth(7);
    const thickened = currentTabObjects(store.getState())[0];
    assert.ok(thickened?.type === 'box' && thickened.borderWidth === 7);
    assert.strictEqual(thickened.height, sampleRect.height);

    assert.strictEqual(store.getState().nudgeSelected(10, -5), true);
    assert.strictEqual(currentTabObjects(store.getState())[0]?.x, 20);
    assert.strictEqual(currentTabObjects(store.getState())[0]?.y, 15);

    assert.strictEqual(store.getState().copySelectedObject(), true);
    assert.strictEqual(posted.at(-1)?.type, 'objectCopied');
    assert.strictEqual(store.getState().pasteObject(), true);
    assert.strictEqual(currentTabObjects(store.getState()).length, 2);

    store.getState().requestPaste(12, 18);
    assert.deepStrictEqual(posted.at(-1), {
      type: 'paste',
      tab: 't1',
      hasObject: true,
      x: 12,
      y: 18,
    });
    store.getState().receive({
      type: 'pastedImage',
      tab: 't1',
      assetId: 'a1',
      width: 50,
      height: 30,
      x: 12,
      y: 18,
    });
    assert.strictEqual(currentTabObjects(store.getState()).length, 3);
    const pastedImg = currentTabObjects(store.getState())[2];
    assert.ok(pastedImg?.type === 'image');
    assert.strictEqual(pastedImg.assetId, 'a1');
    assert.strictEqual(pastedImg.x, 12);
    assert.strictEqual(pastedImg.y, 18);

    const revAtSave =
      store.getState().tabs.get('t1')?.history?.present.revision ?? -1;
    store.getState().receive({
      type: 'saved',
      tab: 't1',
      savedRevision: revAtSave,
      size: 256,
    });
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
    assert.strictEqual(store.getState().painting?.size, 256);

    assert.strictEqual(store.getState().undo(), true);
    assert.strictEqual(currentTabObjects(store.getState()).length, 2);
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);

    assert.strictEqual(store.getState().redo(), true);
    assert.strictEqual(currentTabObjects(store.getState()).length, 3);
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);

    store.getState().deleteSelected();
    assert.strictEqual(currentTabObjects(store.getState()).length, 2);
  });

  test('discards empty borderless text boxes on finish and keeps non-empty edits as one undo step', () => {
    const posted: PaintToHost[] = [];
    const store = openTab((msg) => posted.push(msg));

    const emptyText: BoxObject = {
      ...sampleRect,
      id: 't-empty',
      borderWidth: 0,
      autoWidth: true,
    };
    store.getState().addObject(emptyText, { editText: true });
    assert.strictEqual(
      store.getState().tabs.get('t1')?.editingTextId,
      't-empty',
    );
    store.getState().endEditText();
    assert.strictEqual(currentTabObjects(store.getState()).length, 0);
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
    assert.strictEqual(posted.length, 0);

    const realText: BoxObject = {
      ...sampleRect,
      id: 't-real',
      borderWidth: 0,
      autoWidth: true,
    };
    store.getState().addObject(realText, { editText: true });
    store.getState().updateEditingText('t-real', 'Hello');
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);
    const liveDraftSync = posted.at(-1);
    assert.ok(
      liveDraftSync?.type === 'syncObjects' &&
        liveDraftSync.objects.length === 1 &&
        liveDraftSync.revision > 0,
    );
    store.getState().setFont('mono');
    store.getState().setFontSizeEm(3);
    store.getState().endEditText();

    const objects = currentTabObjects(store.getState());
    assert.strictEqual(objects.length, 1);
    const savedBox = objects[0];
    assert.ok(savedBox?.type === 'box');
    assert.strictEqual(savedBox.text, 'Hello');
    assert.strictEqual(savedBox.font, 'mono');
    assert.strictEqual(savedBox.fontSizeEm, 3);
    assert.strictEqual(store.getState().undo(), true);
    assert.strictEqual(currentTabObjects(store.getState()).length, 0);
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
  });

  test('answers requestRender using the registered live renderer', async () => {
    const posted: PaintToHost[] = [];
    const store = openTab((msg) => posted.push(msg));
    const renderedBytes = new Uint8Array([1, 2, 3, 4]);
    const unregister = store
      .getState()
      .registerRenderer('t1', () => Promise.resolve(renderedBytes));

    store.getState().receive({
      type: 'requestRender',
      tab: 't1',
      requestId: 'r42',
      mimeType: 'image/png',
      version: 'v1:0',
      objects: [samplePencil],
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(posted.at(-1), {
      type: 'rendered',
      tab: 't1',
      requestId: 'r42',
      bytes: renderedBytes,
    });
    assert.strictEqual(
      await store.getState().renderActive('image/png'),
      renderedBytes,
    );
    unregister();
    assert.strictEqual(
      await store.getState().renderActive('image/png'),
      undefined,
    );
  });

  test('avoids savedRevision collision after reload, preserves savedRevision on error, and sends assetId on image paste', () => {
    const posted: PaintToHost[] = [];
    const store = createPaintStore((msg) => posted.push(msg));
    store.getState().receive({
      type: 'show',
      tab: 't1',
      file: '/photos/a.png',
    });
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/a.png',
      size: 100,
      version: 'v1:0',
      objects: [],
      revision: 0,
      savedRevision: 1,
    });
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);
    store.getState().addObject(sampleRect);
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);
    const nextRev =
      store.getState().tabs.get('t1')?.history?.present.revision ?? 0;
    assert.strictEqual(nextRev, 2);

    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/a.png',
      error: 'Read failed',
    });
    assert.strictEqual(store.getState().tabs.get('t1')?.savedRevision, 1);

    store.getState().receive({
      type: 'pastedImage',
      tab: 't1',
      assetId: 'asset-9',
      width: 20,
      height: 10,
      x: 0,
      y: 0,
    });
    store.getState().requestPaste(4, 5);
    assert.deepStrictEqual(posted.at(-1), {
      type: 'paste',
      tab: 't1',
      hasObject: true,
      assetId: 'asset-9',
      x: 4,
      y: 5,
    });
  });

  test('keeps independent per-tool presets, syncs setPrefs, and allows deselecting objects without switching to Select', () => {
    const posted: PaintToHost[] = [];
    const store = openTab((msg) => posted.push(msg));

    store.getState().setTool('pencil');
    store.getState().setColor('#00ff00');
    store.getState().setStrokeWidth(8);

    store.getState().setTool('text');
    store.getState().setColor('#0000ff');
    store.getState().setFont('mono');
    store.getState().setFontSizeEm(5);

    store.getState().setTool('rectangle');
    store.getState().setColor('#ffff00');
    store.getState().setStrokeWidth(4);

    assert.deepStrictEqual(store.getState().pencil, {
      color: '#00ff00',
      strokeWidth: 8,
    });
    assert.deepStrictEqual(store.getState().text, {
      color: '#0000ff',
      font: 'mono',
      fontSizeEm: 5,
    });
    assert.deepStrictEqual(store.getState().rectangle, {
      color: '#ffff00',
      strokeWidth: 4,
    });
    assert.deepStrictEqual(posted.at(-1), {
      type: 'setPrefs',
      prefs: {
        tool: 'rectangle',
        pencil: { color: '#00ff00', strokeWidth: 8 },
        text: { color: '#0000ff', font: 'mono', fontSizeEm: 5 },
        rectangle: { color: '#ffff00', strokeWidth: 4 },
      },
    });

    store.getState().addObject({
      ...sampleRect,
      color: store.getState().rectangle.color,
      borderWidth: store.getState().rectangle.strokeWidth,
    });
    assert.strictEqual(store.getState().tabs.get('t1')?.selectedId, 'b1');
    assert.strictEqual(store.getState().tool, 'rectangle');

    store.getState().selectObject(undefined);
    assert.strictEqual(store.getState().tabs.get('t1')?.selectedId, undefined);
    assert.strictEqual(store.getState().tool, 'rectangle');

    const countBeforeHostPrefs = posted.length;
    store.getState().receive({
      type: 'prefs',
      prefs: {
        tool: 'pencil',
        pencil: { color: '#ff0000', strokeWidth: 2 },
        text: { color: '#00ff00', font: 'sans', fontSizeEm: 3 },
        rectangle: { color: '#0000ff', strokeWidth: 6 },
      },
    });
    assert.strictEqual(posted.length, countBeforeHostPrefs);
    assert.strictEqual(store.getState().tool, 'pencil');
    assert.strictEqual(store.getState().pencil.strokeWidth, 2);

    store.getState().selectObject('b1');
    store.getState().setColor('#ffff00');
    store.getState().setStrokeWidth(8);
    assert.deepStrictEqual(store.getState().pencil, {
      color: '#ff0000',
      strokeWidth: 2,
    });
    assert.deepStrictEqual(store.getState().rectangle, {
      color: '#ffff00',
      strokeWidth: 8,
    });
  });
});
