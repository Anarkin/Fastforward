import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  createPaintStore,
  currentTabObjects,
} from '../../../../../tools/paint/page/store';
import type { BoxObject } from '../../../../../tools/paint/shared/objects';
import type { PaintToHost } from '../../../../../tools/paint/shared/protocol';

const box = (id: string): BoxObject => ({
  id,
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
});

function opened() {
  const posted: PaintToHost[] = [];
  const store = createPaintStore((message) => posted.push(message));
  store.getState().receive({ type: 'show', tab: 't1', file: '/a.png' });
  store.getState().receive({
    type: 'painting',
    tab: 't1',
    file: '/a.png',
    version: 'v1:0',
    objects: [],
    revision: 0,
    savedRevision: 0,
  });
  for (const id of ['a', 'b', 'c']) {
    store.getState().addObject(box(id));
  }
  return {
    posted,
    state: () => store.getState(),
    ids: () => currentTabObjects(store.getState()).map((each) => each.id),
    selected: () => store.getState().tabs.get('t1')?.selectedId,
  };
}

suite('Paint layers in the store', () => {
  test('moves a layer in the stack as one step to undo, selecting it and telling the main process, and takes a move to its own place for none', () => {
    const { posted, state, ids, selected } = opened();
    state().placeObject('a', 2);
    assert.deepStrictEqual(ids(), ['b', 'c', 'a']);
    assert.strictEqual(selected(), 'a');
    const synced = posted.at(-1);
    assert.ok(synced?.type === 'syncObjects');
    assert.deepStrictEqual(
      synced.objects.map((each) => each.id),
      ['b', 'c', 'a'],
    );

    const before = posted.length;
    state().placeObject('a', 2);
    assert.strictEqual(posted.length, before);
    state().undo();
    assert.deepStrictEqual(ids(), ['a', 'b', 'c']);
  });

  test('deletes any layer as one step to undo, keeping another one selected and the one deleted no longer', () => {
    const { state, ids, selected } = opened();
    state().selectObject('b');
    state().deleteObject('a');
    assert.deepStrictEqual(ids(), ['b', 'c']);
    assert.strictEqual(selected(), 'b');
    state().deleteObject('b');
    assert.deepStrictEqual(ids(), ['c']);
    assert.strictEqual(selected(), undefined);
    state().undo();
    state().undo();
    assert.deepStrictEqual(ids(), ['a', 'b', 'c']);
  });

  test('finishes the text being typed before the stack changes, so neither is lost', () => {
    const { state, ids } = opened();
    state().beginEditText('c');
    state().updateEditingText('c', 'Typed');
    state().placeObject('c', 0);
    assert.deepStrictEqual(ids(), ['c', 'a', 'b']);
    assert.strictEqual(state().tabs.get('t1')?.editingTextId, undefined);
    const typed = currentTabObjects(state())[0];
    assert.ok(typed.type === 'box');
    assert.strictEqual(typed.text, 'Typed');
    state().undo();
    assert.deepStrictEqual(ids(), ['a', 'b', 'c']);
    const kept = currentTabObjects(state())[2];
    assert.ok(kept.type === 'box');
    assert.strictEqual(kept.text, 'Typed');
  });
});
