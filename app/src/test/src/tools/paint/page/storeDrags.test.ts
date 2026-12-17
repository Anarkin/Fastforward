import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { handleObjectResizeDown } from '../../../../../tools/paint/page/stagePointers';
import {
  createPaintStore,
  currentTabObjects,
  isCurrentTabDirty,
} from '../../../../../tools/paint/page/store';
import type { BoxObject } from '../../../../../tools/paint/shared/objects';

const box: BoxObject = {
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

function opened() {
  const store = createPaintStore(() => undefined);
  const state = () => store.getState();
  state().receive({ type: 'show', tab: 't1', file: '/a.png' });
  const painted = (version: string) =>
    state().receive({
      type: 'painting',
      tab: 't1',
      file: '/a.png',
      version,
      objects: [],
      revision: 0,
      savedRevision: 0,
    });
  painted('v1:0');
  state().addObject(box);
  return {
    state,
    painted,
    places: () => currentTabObjects(state()).map(({ x }) => x),
    dirty: () => isCurrentTabDirty(state()),
  };
}

suite('Paint object drags in the store', () => {
  test('shows an object as it is dragged and records the drag as one step once it ends, a press that moved nothing as none', () => {
    const { state, places } = opened();
    const pressed = state().dragObject('t1', 'b1');
    pressed.end();
    const drag = state().dragObject('t1', 'b1');
    drag.move({ ...box, x: 30 });
    drag.move({ ...box, x: 50 });
    assert.deepStrictEqual(places(), [50]);
    drag.end();
    drag.move({ ...box, x: 70 });
    drag.end();
    assert.deepStrictEqual(places(), [50]);
    state().undo();
    assert.deepStrictEqual(places(), [10]);
    state().undo();
    assert.deepStrictEqual(places(), []);
  });

  test('ends a drag before a step back, so undoing while the button is held takes back the drag and never leaves an object drawn in a tab that counts as saved', () => {
    const { state, places, dirty } = opened();
    const drag = state().dragObject('t1', 'b1');
    drag.move({ ...box, x: 50 });
    state().undo();
    assert.deepStrictEqual(places(), [10]);
    drag.move({ ...box, x: 90 });
    drag.end();
    assert.deepStrictEqual(places(), [10]);
    assert.strictEqual(dirty(), true);
    state().undo();
    assert.deepStrictEqual(places(), []);
    assert.strictEqual(dirty(), false);
    state().redo();
    state().redo();
    assert.deepStrictEqual(places(), [50]);
  });

  test('drops a drag whose picture was read anew meanwhile, rather than putting the objects of before back over it', () => {
    const { state, painted, places, dirty } = opened();
    const drag = state().dragObject('t1', 'b1');
    drag.move({ ...box, x: 50 });
    painted('v2:0');
    drag.move({ ...box, x: 60 });
    drag.end();
    assert.deepStrictEqual(places(), []);
    assert.strictEqual(dirty(), false);
  });

  test('ends a drag before another change to the objects, so one deleted while dragged stays deleted', () => {
    const { state, places } = opened();
    const drag = state().dragObject('t1', 'b1');
    drag.move({ ...box, x: 50 });
    state().deleteSelected();
    drag.move({ ...box, x: 60 });
    drag.end();
    assert.deepStrictEqual(places(), []);
    state().undo();
    assert.deepStrictEqual(places(), [50]);
  });

  test('ignores zero-delta resize handle drags and drag-out-and-back resizes without dirtying or clearing autoWidth', () => {
    const dom = new JSDOM(
      '<!doctype html><div><canvas></canvas><span></span></div>',
    );
    const canvas = dom.window.document.querySelector('canvas');
    const grip = dom.window.document.querySelector('span');
    assert.ok(canvas && grip);
    canvas.getBoundingClientRect = () => ({
      left: 0,
      top: 0,
      width: 200,
      height: 200,
      right: 200,
      bottom: 200,
      x: 0,
      y: 0,
      toJSON: () => ({}),
    });
    grip.setPointerCapture = () => undefined;

    const autoText: BoxObject = {
      ...box,
      id: 'tb-auto',
      borderWidth: 0,
      text: 'Hi',
      autoWidth: true,
    };
    const store = createPaintStore(() => undefined);
    store.getState().receive({ type: 'show', tab: 't1', file: '/a.png' });
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/a.png',
      version: 'v1:0',
      objects: [autoText],
      revision: 1,
      savedRevision: 1,
    });
    store.getState().selectObject('tb-auto');

    const pointerEvent = (type: string, clientX: number, clientY: number) =>
      Object.assign(
        new dom.window.Event(type, { bubbles: true, cancelable: true }),
        {
          button: 0,
          pointerId: 1,
          clientX,
          clientY,
          ctrlKey: false,
          metaKey: false,
          altKey: false,
          shiftKey: false,
        },
      );

    const ctx = {
      tab: 't1',
      size: { width: 200, height: 200 },
      tool: 'select' as const,
      text: store.getState().text,
      pencil: store.getState().pencil,
      rectangle: store.getState().rectangle,
      fill: store.getState().fill,
      objects: currentTabObjects(store.getState()),
      currentObjects: () => currentTabObjects(store.getState()),
      selectedObject: autoText,
      editingTextId: undefined,
      stageElement: () => null,
      canvasElement: () => canvas,
      drawnScene: () => undefined,
      drawnApart: () => undefined,
      setHoverCursor: () => undefined,
      setDraft: () => undefined,
      setTextDraftRect: () => undefined,
      selectObject: store.getState().selectObject,
      beginEditText: store.getState().beginEditText,
      endEditText: store.getState().endEditText,
      addObject: store.getState().addObject,
      dragObject: store.getState().dragObject,
      commitFromBase: store.getState().commitFromBase,
      onFocusSurface: () => undefined,
    };

    const down = {
      button: 0,
      pointerId: 1,
      clientX: 70,
      clientY: 40,
      ctrlKey: false,
      metaKey: false,
      altKey: false,
      shiftKey: false,
      currentTarget: grip,
      preventDefault: () => undefined,
      stopPropagation: () => undefined,
    };
    handleObjectResizeDown(down, 'e', ctx);
    grip.dispatchEvent(pointerEvent('pointermove', 70.2, 40.1));
    grip.dispatchEvent(pointerEvent('pointerup', 70.2, 40.1));
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
    const afterSubPixel = currentTabObjects(store.getState())[0];
    assert.ok(
      afterSubPixel?.type === 'box' && afterSubPixel.autoWidth === true,
    );

    handleObjectResizeDown(down, 'e', ctx);
    grip.dispatchEvent(pointerEvent('pointermove', 95, 40));
    grip.dispatchEvent(pointerEvent('pointermove', 70, 40));
    grip.dispatchEvent(pointerEvent('pointerup', 70, 40));
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
    const afterRoundTrip = currentTabObjects(store.getState())[0];
    assert.ok(
      afterRoundTrip?.type === 'box' && afterRoundTrip.autoWidth === true,
    );

    const fittedText: BoxObject = {
      ...autoText,
      height: 36,
    };
    const fittedStore = createPaintStore(() => undefined);
    fittedStore.getState().receive({ type: 'show', tab: 't1', file: '/a.png' });
    fittedStore.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/a.png',
      version: 'v1:0',
      objects: [fittedText],
      revision: 1,
      savedRevision: 1,
    });
    fittedStore.getState().selectObject('tb-auto');
    handleObjectResizeDown(down, 's', {
      ...ctx,
      objects: currentTabObjects(fittedStore.getState()),
      currentObjects: () => currentTabObjects(fittedStore.getState()),
      selectedObject: fittedText,
      selectObject: fittedStore.getState().selectObject,
      beginEditText: fittedStore.getState().beginEditText,
      endEditText: fittedStore.getState().endEditText,
      addObject: fittedStore.getState().addObject,
      dragObject: fittedStore.getState().dragObject,
      commitFromBase: fittedStore.getState().commitFromBase,
    });
    grip.dispatchEvent(pointerEvent('pointermove', 70, 20));
    grip.dispatchEvent(pointerEvent('pointerup', 70, 20));
    assert.strictEqual(isCurrentTabDirty(fittedStore.getState()), false);
  });
});
