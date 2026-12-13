import * as assert from 'node:assert';
import { suite, test } from 'vitest';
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
});
