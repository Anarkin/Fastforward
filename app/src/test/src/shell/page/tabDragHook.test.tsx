import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, useRef } from 'react';
import { afterEach, suite, test, vi } from 'vitest';
import type { TabInfo } from '../../../../shell/shared/protocol';
import { useTabDrag, type Tearing } from '../../../../shell/page/tabDrag';

const tabs: readonly TabInfo[] = [
  { id: '1', tool: 'git', name: 'one' },
  { id: '2', tool: 'git', name: 'two' },
];

interface Harness {
  readonly tearing: Tearing;
  readonly actions: string[];
  readonly released: number[];
  readonly stripBox: {
    top: number;
    bottom: number;
    left: number;
    width: number;
  };
}

function DragProbe({
  harness,
  tearing,
  currentTabs = tabs,
  onReady,
}: {
  readonly harness: Harness;
  readonly tearing: Tearing | undefined;
  readonly currentTabs?: readonly TabInfo[];
  readonly onReady: (
    drag: ReturnType<typeof useTabDrag>,
    strip: HTMLDivElement,
  ) => void;
}) {
  const strip = useRef<HTMLDivElement>(null);
  const drag = useTabDrag(
    strip,
    currentTabs,
    currentTabs[0]?.id,
    () => {},
    () => {},
    tearing,
  );
  return (
    <div
      ref={(node) => {
        strip.current = node;
        if (node !== null) {
          Reflect.set(node, 'getBoundingClientRect', () => harness.stripBox);
          Reflect.set(node, 'setPointerCapture', () => {});
          Reflect.set(node, 'hasPointerCapture', () => true);
          Reflect.set(node, 'releasePointerCapture', (id: number) =>
            harness.released.push(id),
          );
          onReady(drag, node);
        }
      }}
    >
      {drag.shown.map((tab) => (
        <div
          key={tab.id}
          ref={(node) => {
            if (node !== null) {
              Reflect.set(node, 'getBoundingClientRect', () => ({
                left: 0,
                top: 0,
                width: 80,
                height: 30,
              }));
            }
            return drag.element(tab.id)(node);
          }}
        >
          {tab.name}
        </div>
      ))}
    </div>
  );
}

function pointerEvent(
  extra: Partial<React.PointerEvent<HTMLElement>> = {},
): React.PointerEvent<HTMLElement> {
  const raw = {
    pointerId: 7,
    button: 0,
    buttons: 1,
    clientX: 10,
    clientY: 10,
    screenX: 10,
    screenY: 10,
    ctrlKey: false,
    metaKey: false,
    altKey: false,
    shiftKey: false,
    target: null,
    currentTarget: {
      getBoundingClientRect: () => ({ left: 0, top: 0, width: 80, height: 30 }),
    },
    ...extra,
  };
  return Object.setPrototypeOf(raw, Object.prototype);
}

async function mountDrag() {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  vi.stubGlobal('window', dom.window);
  vi.stubGlobal('document', dom.window.document);
  vi.stubGlobal('Element', dom.window.Element);
  vi.stubGlobal(
    'getComputedStyle',
    dom.window.getComputedStyle.bind(dom.window),
  );
  vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

  const actions: string[] = [];
  const released: number[] = [];
  const harness: Harness = {
    actions,
    released,
    stripBox: { top: 0, bottom: 32, left: 0, width: 300 },
    tearing: {
      tear: () => actions.push('tear'),
      to: () => actions.push('to'),
      drop: () => actions.push('drop'),
      cancel: () => actions.push('cancel'),
    },
  };
  const { createRoot } = await import('react-dom/client');
  const main = dom.window.document.querySelector('main');
  assert.ok(main);
  let latest: ReturnType<typeof useTabDrag> | undefined;
  const root = createRoot(main);
  const renderWith = (
    tearing: Tearing | undefined,
    currentTabs: readonly TabInfo[] = tabs,
  ) => {
    act(() => {
      root.render(
        <DragProbe
          harness={harness}
          tearing={tearing}
          currentTabs={currentTabs}
          onReady={(drag) => {
            latest = drag;
          }}
        />,
      );
    });
  };
  renderWith(harness.tearing);
  const tearOut = () => {
    assert.ok(latest !== undefined);
    act(() => {
      latest?.pressing('1').onPointerDown?.(pointerEvent());
    });
    act(() => {
      latest?.dragging.onPointerMove(
        pointerEvent({ clientX: 20, clientY: 10, screenX: 20, screenY: 10 }),
      );
    });
    act(() => {
      latest?.dragging.onPointerMove(
        pointerEvent({
          clientX: 20,
          clientY: 120,
          screenX: 20,
          screenY: 120,
        }),
      );
    });
  };
  return {
    dom,
    root,
    actions,
    released,
    tearOut,
    setTearing: renderWith,
    drag: () => {
      assert.ok(latest !== undefined);
      return latest;
    },
  };
}

suite('Tab drag remote cancellation and cleanup', () => {
  afterEach(() => {
    vi.unstubAllGlobals();
  });

  test('cancels remote tearing on pointercancel instead of dropping', async () => {
    const { dom, root, actions, tearOut, drag } = await mountDrag();
    try {
      tearOut();
      assert.deepStrictEqual(actions, ['tear']);
      act(() => {
        drag().dragging.onPointerCancel(pointerEvent());
      });
      assert.deepStrictEqual(actions, ['tear', 'cancel']);
    } finally {
      act(() => {
        root.unmount();
      });
      dom.window.close();
    }
  });

  test('cancels remote tearing on lostpointercapture while a button is held and drops when released', async () => {
    const held = await mountDrag();
    try {
      held.tearOut();
      act(() => {
        held.drag().dragging.onLostPointerCapture(pointerEvent({ buttons: 1 }));
      });
      assert.deepStrictEqual(held.actions, ['tear', 'cancel']);
    } finally {
      act(() => {
        held.root.unmount();
      });
      held.dom.window.close();
    }

    const done = await mountDrag();
    try {
      done.tearOut();
      act(() => {
        done.drag().dragging.onLostPointerCapture(pointerEvent({ buttons: 0 }));
      });
      assert.deepStrictEqual(done.actions, ['tear', 'drop']);
    } finally {
      act(() => {
        done.root.unmount();
      });
      done.dom.window.close();
    }
  });

  test('releases pointer capture when Escape cancels a remote tear-off', async () => {
    const { dom, root, actions, released, tearOut } = await mountDrag();
    try {
      tearOut();
      act(() => {
        dom.window.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.deepStrictEqual(actions, ['tear', 'cancel']);
      assert.deepStrictEqual(released, [7]);
    } finally {
      act(() => {
        root.unmount();
      });
      dom.window.close();
    }
  });

  test('cancels active remote tearing if the tab bar unmounts mid-drag', async () => {
    const { dom, root, actions, tearOut } = await mountDrag();
    let unmounted = false;
    try {
      tearOut();
      assert.deepStrictEqual(actions, ['tear']);
      act(() => {
        root.unmount();
      });
      unmounted = true;
      assert.deepStrictEqual(actions, ['tear', 'cancel']);
    } finally {
      if (!unmounted) {
        act(() => {
          root.unmount();
        });
      }
      dom.window.close();
    }
  });

  test('still sends move, drop, and cancel when tearing becomes undefined mid-drag', async () => {
    const dropped = await mountDrag();
    try {
      dropped.tearOut();
      dropped.setTearing(undefined);
      act(() => {
        dropped.drag().dragging.onPointerMove(
          pointerEvent({
            clientX: 30,
            clientY: 140,
            screenX: 30,
            screenY: 140,
          }),
        );
      });
      act(() => {
        dropped.drag().dragging.onPointerUp(pointerEvent({ buttons: 0 }));
      });
      assert.deepStrictEqual(dropped.actions, ['tear', 'to', 'drop']);
    } finally {
      act(() => {
        dropped.root.unmount();
      });
      dropped.dom.window.close();
    }

    const cancelled = await mountDrag();
    try {
      cancelled.tearOut();
      cancelled.setTearing(undefined);
      act(() => {
        cancelled.dom.window.dispatchEvent(
          new cancelled.dom.window.KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.deepStrictEqual(cancelled.actions, ['tear', 'cancel']);
    } finally {
      act(() => {
        cancelled.root.unmount();
      });
      cancelled.dom.window.close();
    }
  });

  test('clears a pending pre-capture press when pointer is released outside the strip so later drags do not hijack', async () => {
    const { dom, root, actions, drag } = await mountDrag();
    try {
      act(() => {
        drag()
          .pressing('1')
          .onPointerDown?.(pointerEvent({ pointerId: 7 }));
      });
      act(() => {
        const up = new dom.window.Event('pointerup', { bubbles: true });
        Object.defineProperty(up, 'pointerId', { value: 7 });
        dom.window.dispatchEvent(up);
      });
      act(() => {
        drag().dragging.onPointerMove(
          pointerEvent({
            pointerId: 7,
            clientX: 40,
            clientY: 120,
            screenX: 40,
            screenY: 120,
          }),
        );
      });
      assert.deepStrictEqual(actions, []);
    } finally {
      act(() => {
        root.unmount();
      });
      dom.window.close();
    }
  });

  test('clears dragged state and does not tear off a closed tab mid-drag, and ignores a second pointer while dragging', async () => {
    const { dom, root, actions, drag, setTearing } = await mountDrag();
    try {
      act(() => {
        drag()
          .pressing('1')
          .onPointerDown?.(pointerEvent({ pointerId: 7 }));
      });
      act(() => {
        drag()
          .pressing('2')
          .onPointerDown?.(pointerEvent({ pointerId: 9 }));
      });
      act(() => {
        drag().dragging.onPointerMove(
          pointerEvent({
            pointerId: 7,
            clientX: 25,
            clientY: 10,
            screenX: 25,
            screenY: 10,
          }),
        );
      });
      assert.strictEqual(drag().dragged, '1');

      setTearing(
        {
          tear: () => actions.push('tear'),
          to: () => actions.push('to'),
          drop: () => actions.push('drop'),
          cancel: () => actions.push('cancel'),
        },
        [{ id: '2', tool: 'git', name: 'two' }],
      );
      assert.strictEqual(drag().dragged, undefined);

      act(() => {
        drag().dragging.onPointerMove(
          pointerEvent({
            pointerId: 7,
            clientX: 30,
            clientY: 120,
            screenX: 30,
            screenY: 120,
          }),
        );
      });
      assert.deepStrictEqual(actions, []);
    } finally {
      act(() => {
        root.unmount();
      });
      dom.window.close();
    }
  });
});
