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
  currentTabScene,
  isCurrentTabDirty,
} from '../../../../../tools/paint/page/store';

const flush = () => new Promise<void>((resolve) => setTimeout(resolve, 0));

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

suite('Paint page store snapshot sync and limits', () => {
  test('keeps local editing draft and newer committed edits when a same-version painting snapshot arrives from main', () => {
    const store = openTab(() => undefined);
    const textBox: BoxObject = {
      ...sampleRect,
      id: 'tb1',
      borderWidth: 0,
      text: 'Hi',
      autoWidth: true,
    };
    store.getState().addObject(textBox);
    store.getState().beginEditText('tb1');
    store.getState().updateEditingText('tb1', 'Hi!');
    const draftRev =
      store.getState().tabs.get('t1')?.history?.nextRevision ?? -1;
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/saved.png',
      size: 120,
      version: 'v1:0',
      objects: currentTabObjects(store.getState()),
      revision: draftRev,
      savedRevision: draftRev,
    });
    assert.strictEqual(store.getState().tabs.get('t1')?.editingTextId, 'tb1');
    assert.strictEqual(
      store.getState().tabs.get('t1')?.history?.past.length,
      1,
    );

    store.getState().endEditText();
    const revAfterEdit =
      store.getState().tabs.get('t1')?.history?.present.revision ?? -1;
    store.getState().addObject(samplePencil);
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/saved.png',
      size: 130,
      version: 'v1:0',
      objects: [textBox],
      revision: revAfterEdit,
      savedRevision: revAfterEdit,
    });
    assert.strictEqual(currentTabObjects(store.getState()).length, 2);
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);

    const revBeforeUndo =
      store.getState().tabs.get('t1')?.history?.present.revision ?? -1;
    store.getState().undo();
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/saved.png',
      size: 130,
      version: 'v1:0',
      objects: [textBox, samplePencil],
      revision: revBeforeUndo,
      savedRevision: revAfterEdit,
    });
    assert.strictEqual(currentTabObjects(store.getState()).length, 1);
    assert.strictEqual(
      store.getState().tabs.get('t1')?.history?.future.length,
      1,
    );

    const revertedDraftRev =
      store.getState().tabs.get('t1')?.history?.nextRevision ?? -1;
    store.getState().beginEditText('tb1');
    store.getState().updateEditingText('tb1', 'Hi!!');
    store.getState().updateEditingText('tb1', 'Hi!');
    store.getState().endEditText();
    store.getState().receive({
      type: 'painting',
      tab: 't1',
      file: '/photos/saved.png',
      size: 130,
      version: 'v1:0',
      objects: [{ ...textBox, text: 'Hi!!' }],
      revision: revertedDraftRev,
      savedRevision: revAfterEdit,
    });
    const kept = currentTabObjects(store.getState())[0];
    assert.ok(kept?.type === 'box' && kept.text === 'Hi!');
  });

  test('refuses canvas resizes that shift objects or canvas offsets beyond protocol limits', () => {
    const posted: PaintToHost[] = [];
    const store = openTab((message) => posted.push(message));
    store.getState().addObject({ ...sampleRect, x: 99_500 });
    posted.length = 0;
    store
      .getState()
      .resizeCanvas(
        't1',
        { left: -600, top: 0, width: 800, height: 150 },
        '#ffffff',
      );
    assert.deepStrictEqual(posted, [{ type: 'limitReached', tab: 't1' }]);
    assert.strictEqual(currentTabObjects(store.getState())[0]?.x, 99_500);

    const emptyPosted: PaintToHost[] = [];
    const emptyStore = openTab((message) => emptyPosted.push(message));
    emptyStore
      .getState()
      .resizeCanvas(
        't1',
        { left: -100_001, top: 0, width: 200, height: 150 },
        '#ffffff',
      );
    assert.deepStrictEqual(emptyPosted, [{ type: 'limitReached', tab: 't1' }]);
    assert.strictEqual(
      currentTabScene(emptyStore.getState()).canvas,
      undefined,
    );
  });

  test('treats a text edit reverted back to its original value as clean without pushing a duplicate undo step', () => {
    const store = openTab(() => undefined);
    const textBox: BoxObject = {
      ...sampleRect,
      id: 'tb-revert',
      borderWidth: 0,
      text: '',
      autoWidth: true,
    };
    store.getState().addObject(textBox, { editText: true });
    store.getState().updateEditingText('tb-revert', 'Hello');
    store.getState().endEditText();
    store.getState().addObject(samplePencil);
    store.getState().undo();
    const rev = store.getState().tabs.get('t1')?.history?.present.revision ?? 0;
    store.getState().receive({
      type: 'saved',
      tab: 't1',
      savedRevision: rev,
      size: 150,
    });
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
    const pastBefore =
      store.getState().tabs.get('t1')?.history?.past.length ?? 0;
    const futureBefore =
      store.getState().tabs.get('t1')?.history?.future.length ?? 0;
    assert.strictEqual(futureBefore, 1);

    store.getState().beginEditText('tb-revert');
    store.getState().updateEditingText('tb-revert', 'Hello!');
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);
    store.getState().setColor('#0000ff');
    store.getState().setColor('#ff0000');
    store.getState().updateEditingText('tb-revert', 'Hello');
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
    store.getState().endEditText();

    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
    assert.strictEqual(
      store.getState().tabs.get('t1')?.history?.past.length,
      pastBefore,
    );
    assert.strictEqual(
      store.getState().tabs.get('t1')?.history?.future.length,
      futureBefore,
    );
  });

  test('breaks nudge merge history when saveToFolder advances savedRevision via a painting snapshot', () => {
    const store = createPaintStore(() => undefined);
    store.getState().receive({
      type: 'show',
      tab: 'c1',
      file: '/saves/cap.png',
      unsaved: true,
    });
    store.getState().receive({
      type: 'painting',
      tab: 'c1',
      file: '/saves/cap.png',
      unsaved: true,
      size: 100,
      version: 'cap:0',
      objects: [],
      revision: 0,
      savedRevision: 0,
    });
    store.getState().addObject(sampleRect);
    store.getState().nudgeSelected(5, 0);
    const savedRev =
      store.getState().tabs.get('c1')?.history?.present.revision ?? 0;
    const savedX = currentTabObjects(store.getState())[0]?.x;
    assert.strictEqual(savedX, 15);

    store.getState().receive({
      type: 'painting',
      tab: 'c1',
      file: '/saves/cap.png',
      size: 120,
      version: 'cap:0',
      objects: currentTabObjects(store.getState()),
      revision: savedRev,
      savedRevision: savedRev,
    });
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);

    store.getState().nudgeSelected(5, 0);
    assert.strictEqual(currentTabObjects(store.getState())[0]?.x, 20);
    assert.strictEqual(isCurrentTabDirty(store.getState()), true);

    store.getState().undo();
    assert.strictEqual(currentTabObjects(store.getState())[0]?.x, 15);
    assert.strictEqual(isCurrentTabDirty(store.getState()), false);
  });

  test('discards stale async save, saveToFolder, and copyImage renders superseded by newer saves, reloads, close, or copies', async () => {
    const posted: PaintToHost[] = [];
    const store = openTab((message) => posted.push(message));
    const pending: {
      readonly resolve: (bytes: Uint8Array | undefined) => void;
    }[] = [];
    store.getState().registerRenderer(
      't1',
      () =>
        new Promise<Uint8Array | undefined>((resolve) => {
          pending.push({ resolve });
        }),
    );
    store.getState().addObject(sampleRect);
    posted.length = 0;
    store.getState().saveActive();
    assert.strictEqual(pending.length, 1);

    store.getState().undo();
    store.getState().addObject(samplePencil);
    store.getState().saveActive();
    assert.strictEqual(pending.length, 2);

    pending[1]?.resolve(new Uint8Array([2]));
    await flush();
    pending[0]?.resolve(new Uint8Array([1]));
    await flush();
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'save'),
      [{ type: 'save', tab: 't1', bytes: new Uint8Array([2]), revision: 2 }],
    );

    posted.length = 0;
    store.getState().saveActive();
    assert.strictEqual(pending.length, 3);
    store.getState().readAgain('t1');
    pending[2]?.resolve(new Uint8Array([3]));
    await flush();
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'save'),
      [],
    );

    posted.length = 0;
    store.getState().selectObject(undefined);
    store.getState().copyActiveImage();
    assert.strictEqual(pending.length, 4);
    store.getState().selectObject(samplePencil.id);
    assert.strictEqual(store.getState().copySelectedObject(), true);
    pending[3]?.resolve(new Uint8Array([4]));
    await flush();
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'copyImage'),
      [],
    );

    posted.length = 0;
    store.getState().selectObject(undefined);
    store.getState().copyActiveImage();
    assert.strictEqual(pending.length, 5);
    store.getState().saveActive();
    assert.strictEqual(pending.length, 6);
    pending[4]?.resolve(new Uint8Array([5]));
    pending[5]?.resolve(new Uint8Array([6]));
    await flush();
    assert.strictEqual(
      posted.filter((message) => message.type === 'copyImage').length,
      1,
    );
    assert.strictEqual(
      posted.filter((message) => message.type === 'save').length,
      1,
    );

    posted.length = 0;
    store.getState().saveActiveToFolder();
    assert.strictEqual(pending.length, 7);
    store.getState().receive({ type: 'closed', tab: 't1' });
    pending[6]?.resolve(new Uint8Array([7]));
    await flush();
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'saveToFolder'),
      [],
    );

    const failingPosted: PaintToHost[] = [];
    const failingStore = openTab((message) => failingPosted.push(message));
    failingStore
      .getState()
      .registerRenderer('t1', () => Promise.reject(new Error('canvas failed')));
    failingStore.getState().addObject(sampleRect);
    failingPosted.length = 0;
    failingStore.getState().saveActive();
    await flush();
    assert.deepStrictEqual(failingPosted, [
      { type: 'save', tab: 't1', revision: 1 },
    ]);
  });
});
