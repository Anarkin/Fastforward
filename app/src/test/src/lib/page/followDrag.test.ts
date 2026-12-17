import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { followDrag } from '../../../../lib/page/followDrag';

type DragListener = (event: { buttons: number; target?: unknown }) => void;

function dragTarget(ownerDocument?: ReturnType<typeof listened>) {
  return { ...listened(), ...(ownerDocument && { ownerDocument }) };
}

function listened() {
  const listeners = new Map<string, Set<DragListener>>();
  return {
    addEventListener: (type: string, listener: DragListener) => {
      listeners.set(type, (listeners.get(type) ?? new Set()).add(listener));
    },
    removeEventListener: (type: string, listener: DragListener) => {
      listeners.get(type)?.delete(listener);
    },
    dispatch: (type: string, buttons: number, target?: unknown) => {
      for (const listener of listeners.get(type) ?? []) {
        listener({ buttons, target });
      }
    },
  };
}

suite('Columns', () => {
  test('stops following a drag the browser cancels or takes the pointer from, or whose button went up unseen', () => {
    for (const [type, buttons] of [
      ['pointercancel', 1],
      ['lostpointercapture', 1],
      ['pointerup', 0],
      ['pointermove', 0],
    ] as const) {
      const target = dragTarget();
      let moves = 0;
      let ends = 0;
      followDrag(
        target,
        () => moves++,
        () => ends++,
      );
      target.dispatch('pointermove', 1);
      target.dispatch(type, buttons);
      target.dispatch('pointermove', 1);
      target.dispatch('pointerup', 0);
      assert.deepStrictEqual([moves, ends], [1, 1], type);
    }
  });

  test('ends a drag whose element left the page, as the browser then tells the document alone that the pointer was let go, but not for another element that lets go of its own', () => {
    const page = listened();
    const target = dragTarget(page);
    let ends = 0;
    followDrag(
      target,
      () => undefined,
      () => ends++,
    );
    page.dispatch('lostpointercapture', 1, target);
    page.dispatch('lostpointercapture', 1, {});
    assert.strictEqual(ends, 0);
    page.dispatch('lostpointercapture', 1, page);
    assert.strictEqual(ends, 1);
    page.dispatch('lostpointercapture', 1, page);
    target.dispatch('pointerup', 0);
    assert.strictEqual(ends, 1);
  });

  test('detaches all drag listeners immediately when its stop handle is called, without calling onEnd', () => {
    const page = listened();
    const target = dragTarget(page);
    let moves = 0;
    let ends = 0;
    const stop = followDrag(
      target,
      () => moves++,
      () => ends++,
    );
    target.dispatch('pointermove', 1);
    assert.strictEqual(typeof stop, 'function');
    stop();
    target.dispatch('pointermove', 1);
    target.dispatch('pointerup', 0);
    page.dispatch('lostpointercapture', 1, page);
    assert.deepStrictEqual([moves, ends], [1, 0]);
  });
});
