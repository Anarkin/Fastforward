import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type {
  BoxObject,
  PencilObject,
} from '../../../../../tools/paint/shared/objects';
import {
  paintToHostDecoder,
  type PaintToHost,
} from '../../../../../tools/paint/shared/protocol';
import {
  createPaintStore,
  currentTabCanvasSize,
  currentTabObjects,
  currentTabScene,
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

  test('resizes the canvas as a step of its own, moving the objects with the top left, telling the main process, and measuring pastes by the new size', () => {
    const posted: PaintToHost[] = [];
    const store = openTab((msg) => posted.push(msg));
    store.getState().addObject(sampleRect);
    store.getState().selectObject(undefined);
    assert.deepStrictEqual(currentTabCanvasSize(store.getState()), {
      width: 200,
      height: 150,
    });

    const before = posted.length;
    store
      .getState()
      .resizeCanvas(
        't1',
        { left: 0, top: 0, width: 200, height: 150 },
        '#ffffff',
      );
    assert.strictEqual(posted.length, before);

    store
      .getState()
      .resizeCanvas(
        't1',
        { left: -20, top: 5, width: 220, height: 145 },
        '#111111',
      );
    const canvas = {
      x: 20,
      y: -5,
      width: 220,
      height: 145,
      background: '#111111',
    };
    const moved = { ...sampleRect, x: 30, y: 15 };
    assert.deepStrictEqual(currentTabScene(store.getState()), {
      objects: [moved],
      canvas,
    });
    assert.deepStrictEqual(posted.at(-1), {
      type: 'syncObjects',
      tab: 't1',
      objects: [moved],
      canvas,
      revision: 2,
    });
    assert.strictEqual(
      currentTabCanvasSize(store.getState())?.width,
      canvas.width,
    );

    store.getState().receive({
      type: 'pastedImage',
      tab: 't1',
      assetId: 'a1',
      width: 10,
      height: 10,
      x: 500,
      y: 500,
    });
    const pasted = currentTabObjects(store.getState()).at(-1);
    assert.strictEqual(pasted?.x, 210);
    assert.strictEqual(pasted?.y, 135);
    assert.deepStrictEqual(currentTabScene(store.getState()).canvas, canvas);

    store.getState().undo();
    store.getState().undo();
    assert.deepStrictEqual(currentTabScene(store.getState()), {
      objects: [sampleRect],
    });
    assert.deepStrictEqual(posted.at(-1), {
      type: 'syncObjects',
      tab: 't1',
      objects: [sampleRect],
      revision: 1,
    });
    store.getState().redo();
    assert.deepStrictEqual(currentTabScene(store.getState()).canvas, canvas);
  });

  test('asks for a new image of the size of the view only until it is painted', () => {
    const posted: PaintToHost[] = [];
    const store = createPaintStore((msg) => posted.push(msg));
    const shown = {
      type: 'show',
      tab: 't1',
      file: '/saves/new.png',
      unsaved: true,
    } as const;
    store.getState().receive({ ...shown, unsized: true });
    assert.strictEqual(store.getState().unsized, true);
    store.getState().sizeBlank({ width: 640, height: 480 });
    assert.deepStrictEqual(posted, [
      { type: 'sizeBlank', tab: 't1', width: 640, height: 480 },
    ]);
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/saves/new.png',
      unsaved: true,
      version: 'capture:0:11',
    });
    assert.strictEqual(store.getState().unsized, false);
    store.getState().receive(shown);
    assert.strictEqual(store.getState().unsized, false);
  });

  test('shows the area a tab was resized to when the main process hands it back, and keeps it while the text of a box is typed', () => {
    const posted: PaintToHost[] = [];
    const store = createPaintStore((msg) => posted.push(msg));
    const canvas = { x: 0, y: 0, width: 80, height: 70, background: '#ffffff' };
    store
      .getState()
      .receive({ type: 'show', tab: 't1', file: '/photos/a.png' });
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/a.png',
      size: 100,
      version: 'v1:0',
      objects: [],
      canvas,
      revision: 4,
      savedRevision: 0,
    });
    assert.deepStrictEqual(currentTabScene(store.getState()), {
      objects: [],
      canvas,
    });
    assert.strictEqual(currentTabCanvasSize(store.getState())?.height, 70);

    store
      .getState()
      .addObject({ ...sampleRect, borderWidth: 0 }, { editText: true });
    store.getState().updateEditingText('b1', 'Hi');
    const draft = posted.at(-1);
    assert.ok(draft?.type === 'syncObjects');
    assert.deepStrictEqual(draft.canvas, canvas);
    store.getState().endEditText();
    assert.deepStrictEqual(currentTabScene(store.getState()).canvas, canvas);
  });

  test('answers requestRender using the registered live renderer', async () => {
    const posted: PaintToHost[] = [];
    const store = openTab((msg) => posted.push(msg));
    const renderedBytes = new Uint8Array([1, 2, 3, 4]);
    const scenes: unknown[] = [];
    const unregister = store
      .getState()
      .registerRenderer('t1', (_mimeType, scene) => {
        scenes.push(scene);
        return Promise.resolve(renderedBytes);
      });
    const canvas = { x: 1, y: 2, width: 30, height: 40, background: '#ffffff' };

    store.getState().receive({
      type: 'requestRender',
      tab: 't1',
      requestId: 'r42',
      mimeType: 'image/png',
      version: 'v1:0',
      objects: [samplePencil],
      canvas,
    });
    assert.deepStrictEqual(scenes, [{ objects: [samplePencil], canvas }]);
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
        fill: { color: '#ff0000' },
      },
    });

    store.getState().setTool('fill');
    store.getState().setColor('#00ffff');
    store.getState().setStrokeWidth(9);
    assert.deepStrictEqual(store.getState().fill, { color: '#00ffff' });
    store.getState().addObject({
      id: 'f1',
      type: 'fill',
      color: '#00ffff',
      x: 1,
      y: 2,
      width: 3,
      height: 1,
      runs: new Uint8Array([3, 255]),
    });
    store.getState().setTool('select');
    store.getState().selectObject('f1');
    store.getState().setColor('#ff00ff');
    store.getState().nudgeSelected(4, 5);
    const picked = currentTabObjects(store.getState()).at(-1);
    assert.ok(picked?.type === 'fill');
    assert.deepStrictEqual(
      [picked.color, picked.x, picked.y],
      ['#ff00ff', 5, 7],
    );
    assert.strictEqual(store.getState().fill.color, '#ff00ff');
    store.getState().deleteSelected();
    assert.strictEqual(store.getState().rectangle.color, '#ffff00');
    assert.strictEqual(store.getState().rectangle.strokeWidth, 4);
    store.getState().setTool('rectangle');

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
        fill: { color: '#008000' },
      },
    });
    assert.strictEqual(store.getState().fill.color, '#008000');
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

  test('refuses an edit past what the main process keeps and says so, as every later edit was lost without a word and the file saved without them', () => {
    const posted: PaintToHost[] = [];
    const store = openTab((message) => posted.push(message));
    const limits = () =>
      posted.filter((message) => message.type === 'limitReached').length;
    const strokes = Array.from({ length: 2_000 }, (_, at) => ({
      ...samplePencil,
      id: `p${at}`,
    }));
    store.getState().commitFromBase([], strokes);
    assert.strictEqual(currentTabObjects(store.getState()).length, 2_000);
    assert.strictEqual(limits(), 0);

    store.getState().addObject({ ...samplePencil, id: 'one more' });
    store.getState().addObject(sampleRect, { editText: true });
    store
      .getState()
      .commitFromBase(strokes, [...strokes, { ...samplePencil, id: 'x' }]);
    store.getState().selectObject('p0');
    store.getState().copySelectedObject();
    store.getState().pasteObject();
    assert.strictEqual(currentTabObjects(store.getState()).length, 2_000);
    assert.strictEqual(limits(), 4);
    for (const message of posted) {
      assert.notStrictEqual(paintToHostDecoder.decode(message), undefined);
    }

    store.getState().deleteSelected();
    store.getState().addObject({ ...samplePencil, id: 'one more' });
    assert.strictEqual(currentTabObjects(store.getState()).length, 2_000);
    assert.strictEqual(limits(), 4);
  });

  test('keeps the text a box had where more of it would not be kept', () => {
    const posted: PaintToHost[] = [];
    const store = openTab((message) => posted.push(message));
    store.getState().addObject(sampleRect, { editText: true });
    store.getState().updateEditingText('b1', 'kept');
    store.getState().updateEditingText('b1', 'x'.repeat(40_000));
    store.getState().endEditText();
    const [box] = currentTabObjects(store.getState());
    assert.ok(box?.type === 'box');
    assert.strictEqual(box.text, 'kept');
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'limitReached'),
      [{ type: 'limitReached', tab: 't1' }],
    );
  });

  test('takes a whole run of nudges of an object back in one step, as a key held for a few seconds pushed every stroke out of the history', () => {
    const store = openTab(() => undefined);
    store.getState().addObject(samplePencil);
    store.getState().addObject(sampleRect);
    for (let step = 0; step < 150; step++) {
      store.getState().nudgeSelected(1, 0);
    }
    const xOf = (id: string) =>
      currentTabObjects(store.getState()).find((each) => each.id === id)?.x;
    assert.strictEqual(xOf('b1'), sampleRect.x + 150);
    store.getState().undo();
    assert.strictEqual(xOf('b1'), sampleRect.x);
    store.getState().redo();
    assert.strictEqual(xOf('b1'), sampleRect.x + 150);
    store.getState().selectObject('p1');
    store.getState().nudgeSelected(0, 5);
    store.getState().undo();
    assert.strictEqual(xOf('b1'), sampleRect.x + 150);
    store.getState().undo();
    store.getState().undo();
    assert.deepStrictEqual(
      currentTabObjects(store.getState()).map(({ id }) => id),
      ['p1'],
    );
  });

  test('asks what to do with a file changed on disk until it is answered', () => {
    const posted: PaintToHost[] = [];
    const store = openTab((message) => posted.push(message));
    const asking = () => store.getState().tabs.get('t1')?.askingChanged;
    store.getState().receive({ type: 'askChangedOnDisk', tab: 't1' });
    assert.strictEqual(asking(), true);
    store.getState().answerChanged('t1');
    assert.strictEqual(asking(), false);
    store.getState().readAgain('t1');
    store.getState().save(undefined, 3, 't1', true);
    assert.deepStrictEqual(posted, [
      { type: 'readAgain', tab: 't1' },
      { type: 'save', tab: 't1', revision: 3, overwrite: true },
    ]);
  });
});
