import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, useRef } from 'react';
import { suite, test } from 'vitest';
import type { ChangeArea } from '../../../../../tools/git/shared/protocol';
import type { FileHit } from '../../../../../tools/git/page/fileHits';
import type { FileRowLook } from '../../../../../tools/git/page/fileRowLooks';
import type { FilesDragPayload } from '../../../../../tools/git/page/filesDrag';
import { FilesPointer } from '../../../../../tools/git/page/filesPointer';
import { fileChange } from '../../../../helpers/gitValues';

function makeHit(
  index: number,
  top: number,
  height: number,
  pinned = false,
): FileHit {
  return {
    index,
    top,
    height,
    width: 200,
    nameLeft: 16,
    mark: undefined,
    pinned,
    parts: [],
  };
}

function fileLook(
  path: string,
  area: ChangeArea,
  selected = false,
): FileRowLook {
  return {
    kind: 'file',
    key: `${area}:file:${path}`,
    area,
    selected,
    name: path,
    path,
    root: '/repo',
    depth: 0,
    change: fileChange(path),
  };
}

function folderLook(
  path: string,
  area: ChangeArea,
  changed: boolean,
): FileRowLook {
  return {
    kind: 'folder',
    key: `${area}:folder:${path}`,
    area,
    selected: false,
    name: path,
    path,
    root: '/repo',
    depth: 0,
    open: true,
    changed,
    dimmed: !changed,
  };
}

interface HarnessProps {
  readonly hits: { current: readonly FileHit[] };
  readonly looks: readonly (FileRowLook | undefined)[];
  readonly cursor?: string | undefined;
  readonly dragScope?: string | undefined;
  readonly onRow: (index: number) => void;
  readonly onToggleFolder: (index: number) => void;
  readonly onMenu?: (
    index: number | undefined,
    at: { readonly x: number; readonly y: number },
  ) => boolean;
  readonly onDrop: (payload: FilesDragPayload) => void;
  readonly onDropAreaChange: (area: ChangeArea | undefined) => void;
}

async function withPointerDom(
  run: (api: {
    readonly dom: JSDOM;
    readonly render: (props: HarnessProps) => Promise<void>;
    readonly listEl: () => HTMLDivElement;
    readonly pointerEvent: (
      type: string,
      init: {
        clientX: number;
        clientY: number;
        button?: number;
        buttons?: number;
      },
    ) => Event;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>');
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    Node: dom.window.Node,
    requestAnimationFrame: () => 1,
    cancelAnimationFrame: () => undefined,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  dom.window.requestAnimationFrame = () => 1;
  dom.window.cancelAnimationFrame = () => undefined;
  const { createRoot } = await import('react-dom/client');
  const main = dom.window.document.querySelector('main');
  assert.ok(main);
  const root = createRoot(main);
  let listNode: HTMLDivElement | null = null;
  function Harness(props: HarnessProps) {
    const list = useRef<HTMLDivElement>(null);
    return (
      <div
        ref={(el) => {
          list.current = el;
          listNode = el;
          if (el !== null) {
            Object.defineProperty(el, 'clientWidth', {
              configurable: true,
              value: 200,
            });
            Object.defineProperty(el, 'clientHeight', {
              configurable: true,
              value: 100,
            });
            Object.defineProperty(el, 'clientLeft', {
              configurable: true,
              value: 0,
            });
            Object.defineProperty(el, 'clientTop', {
              configurable: true,
              value: 0,
            });
            el.getBoundingClientRect = () => ({
              x: 0,
              y: 0,
              left: 0,
              top: 0,
              right: 200,
              bottom: 100,
              width: 200,
              height: 100,
              toJSON: () => ({}),
            });
          }
        }}
        className="virtual-rows"
      >
        <FilesPointer
          list={list}
          hits={props.hits}
          line={20}
          cursor={props.cursor}
          lookOf={(index) => props.looks[index]}
          onRow={(index) => props.onRow(index)}
          onToggleFolder={(index) => props.onToggleFolder(index)}
          onMenu={(index, at) => props.onMenu?.(index, at) ?? false}
          dragScope={props.dragScope}
          dragPayload={(index) => {
            const look = props.looks[index];
            if (look?.kind !== 'file' || look.area === undefined) {
              return undefined;
            }
            return {
              sourceArea: look.area,
              targetArea: look.area === 'unstaged' ? 'staged' : 'unstaged',
              paths: [look.path],
              label: look.name,
            };
          }}
          onDrop={props.onDrop}
          onDropAreaChange={props.onDropAreaChange}
        />
      </div>
    );
  }
  const pointerEvent = (
    type: string,
    init: {
      clientX: number;
      clientY: number;
      button?: number;
      buttons?: number;
    },
  ) => {
    const event = new dom.window.MouseEvent(type, {
      bubbles: true,
      cancelable: true,
      clientX: init.clientX,
      clientY: init.clientY,
      button: init.button ?? 0,
      buttons: init.buttons ?? 1,
    });
    return event;
  };
  try {
    await run({
      dom,
      render: async (props) => {
        await act(async () => {
          root.render(<Harness {...props} />);
        });
      },
      listEl: () => {
        assert.ok(listNode);
        return listNode;
      },
      pointerEvent,
    });
  } finally {
    await act(async () => {
      root.unmount();
    });
    Object.assign(globalThis, saved);
  }
}

suite('FilesPointer drag lifecycle and double-click rules', () => {
  test('Escape cancels a drag in capture phase, detaches listeners, and keeps click suppressed until pointer release', async () => {
    await withPointerDom(async ({ dom, render, listEl, pointerEvent }) => {
      const clickedRows: number[] = [];
      const dropped: FilesDragPayload[] = [];
      const dropAreas: (ChangeArea | undefined)[] = [];
      const hits = {
        current: [makeHit(0, 0, 20), makeHit(1, 20, 20)],
      };
      const looks = [fileLook('a.ts', 'staged'), fileLook('b.ts', 'unstaged')];
      await render({
        hits,
        looks,
        dragScope: 'working-tree',
        onRow: (index) => clickedRows.push(index),
        onToggleFolder: () => undefined,
        onDrop: (payload) => dropped.push(payload),
        onDropAreaChange: (area) => dropAreas.push(area),
      });

      let bubbleSawEscape = false;
      const onBubbleEscape = () => {
        bubbleSawEscape = true;
      };
      dom.window.addEventListener('keydown', onBubbleEscape);
      try {
        await act(async () => {
          listEl().dispatchEvent(
            pointerEvent('pointerdown', { clientX: 30, clientY: 10 }),
          );
          dom.window.dispatchEvent(
            pointerEvent('pointermove', { clientX: 40, clientY: 30 }),
          );
        });
        assert.ok(
          dom.window.document.querySelector('.files-drag-ghost') !== null,
        );
        assert.strictEqual(dropAreas.at(-1), 'unstaged');

        await act(async () => {
          dom.window.dispatchEvent(
            new dom.window.KeyboardEvent('keydown', {
              key: 'Escape',
              bubbles: true,
              cancelable: true,
            }),
          );
        });
        assert.strictEqual(bubbleSawEscape, false);
        assert.strictEqual(
          dom.window.document.querySelector('.files-drag-ghost') === null,
          true,
        );
        assert.strictEqual(dropAreas.at(-1), undefined);
        assert.strictEqual(dropped.length, 0);

        await new Promise((resolve) => setTimeout(resolve, 10));
        await act(async () => {
          dom.window.dispatchEvent(
            pointerEvent('pointerup', { clientX: 40, clientY: 30, buttons: 0 }),
          );
          listEl().dispatchEvent(
            new dom.window.MouseEvent('click', {
              bubbles: true,
              clientX: 40,
              clientY: 30,
              button: 0,
            }),
          );
        });
        assert.deepStrictEqual(clickedRows, []);
        assert.strictEqual(dropped.length, 0);

        await new Promise((resolve) => setTimeout(resolve, 10));
        await act(async () => {
          listEl().dispatchEvent(
            pointerEvent('pointerdown', { clientX: 40, clientY: 30 }),
          );
          dom.window.dispatchEvent(
            pointerEvent('pointerup', { clientX: 40, clientY: 30, buttons: 0 }),
          );
          listEl().dispatchEvent(
            new dom.window.MouseEvent('click', {
              bubbles: true,
              clientX: 40,
              clientY: 30,
              button: 0,
            }),
          );
        });
        assert.deepStrictEqual(clickedRows, [1]);
      } finally {
        dom.window.removeEventListener('keydown', onBubbleEscape);
      }
    });
  });

  test('cancels an active drag when dragScope changes, uses latest lookOf/onDrop mid-drag, and ignores off-screen rows for floating zones', async () => {
    await withPointerDom(async ({ dom, render, listEl, pointerEvent }) => {
      const droppedV1: FilesDragPayload[] = [];
      const droppedV2: FilesDragPayload[] = [];
      const dropAreas: (ChangeArea | undefined)[] = [];
      const hits = {
        current: [makeHit(0, 0, 20), makeHit(1, 100, 20)],
      };
      const baseProps: HarnessProps = {
        hits,
        looks: [fileLook('a.ts', 'unstaged'), fileLook('s.ts', 'staged')],
        dragScope: 'working-tree',
        onRow: () => undefined,
        onToggleFolder: () => undefined,
        onDrop: (payload) => droppedV1.push(payload),
        onDropAreaChange: (area) => dropAreas.push(area),
      };
      await render(baseProps);

      await act(async () => {
        listEl().dispatchEvent(
          pointerEvent('pointerdown', { clientX: 30, clientY: 10 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointermove', { clientX: 40, clientY: 10 }),
        );
      });
      assert.strictEqual(
        dom.window.document.querySelector(
          '.files-drop-zone[data-drag-target="staged"]',
        ) !== null,
        true,
      );

      hits.current = [makeHit(0, 0, 20), makeHit(1, 20, 20)];
      await render({
        ...baseProps,
        looks: [fileLook('a.ts', 'unstaged'), fileLook('s2.ts', 'staged')],
        onDrop: (payload) => droppedV2.push(payload),
      });
      await act(async () => {
        dom.window.dispatchEvent(
          pointerEvent('pointermove', { clientX: 40, clientY: 30 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointerup', { clientX: 40, clientY: 30, buttons: 0 }),
        );
      });
      assert.strictEqual(droppedV1.length, 0);
      assert.strictEqual(droppedV2.length, 1);

      await act(async () => {
        listEl().dispatchEvent(
          pointerEvent('pointerdown', { clientX: 30, clientY: 10 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointermove', { clientX: 40, clientY: 30 }),
        );
      });
      assert.strictEqual(
        dom.window.document.querySelector('.files-drag-ghost') !== null,
        true,
      );

      await render({
        ...baseProps,
        dragScope: undefined,
        onDrop: (payload) => droppedV2.push(payload),
      });
      assert.strictEqual(
        dom.window.document.querySelector('.files-drag-ghost') === null,
        true,
      );
      assert.strictEqual(dropAreas.at(-1), undefined);
      await act(async () => {
        dom.window.dispatchEvent(
          pointerEvent('pointerup', { clientX: 40, clientY: 30, buttons: 0 }),
        );
      });
      assert.strictEqual(droppedV2.length, 1);
    });
  });

  test('toggles only changed folders on unmodified double-click', async () => {
    await withPointerDom(async ({ dom, render, listEl }) => {
      const toggled: number[] = [];
      const hits = {
        current: [makeHit(0, 0, 20), makeHit(1, 20, 20)],
      };
      await render({
        hits,
        looks: [
          folderLook('changed', 'unstaged', true),
          folderLook('clean', 'unstaged', false),
        ],
        dragScope: 'working-tree',
        onRow: () => undefined,
        onToggleFolder: (index) => toggled.push(index),
        onDrop: () => undefined,
        onDropAreaChange: () => undefined,
      });

      await act(async () => {
        listEl().dispatchEvent(
          new dom.window.MouseEvent('dblclick', {
            bubbles: true,
            clientX: 30,
            clientY: 10,
            ctrlKey: true,
          }),
        );
        listEl().dispatchEvent(
          new dom.window.MouseEvent('dblclick', {
            bubbles: true,
            clientX: 30,
            clientY: 30,
          }),
        );
        listEl().dispatchEvent(
          new dom.window.MouseEvent('dblclick', {
            bubbles: true,
            clientX: 30,
            clientY: 10,
          }),
        );
      });
      assert.deepStrictEqual(toggled, [0]);
    });
  });

  test('anchors keyboard contextmenu on the cursor row rather than the first multi-selected file', async () => {
    await withPointerDom(async ({ dom, render, listEl }) => {
      const opened: (readonly [
        number | undefined,
        { readonly x: number; readonly y: number },
      ])[] = [];
      const hits = {
        current: [makeHit(0, 0, 20), makeHit(1, 20, 20), makeHit(2, 40, 20)],
      };
      const dir = {
        ...folderLook('dir', 'unstaged', true),
        selected: true,
      };
      await render({
        hits,
        looks: [
          fileLook('a.ts', 'unstaged', true),
          fileLook('b.ts', 'unstaged', true),
          dir,
        ],
        cursor: dir.key,
        dragScope: 'working-tree',
        onRow: () => undefined,
        onToggleFolder: () => undefined,
        onMenu: (index, at) => {
          opened.push([index, at]);
          return true;
        },
        onDrop: () => undefined,
        onDropAreaChange: () => undefined,
      });

      await act(async () => {
        listEl().dispatchEvent(
          new dom.window.MouseEvent('contextmenu', {
            bubbles: true,
            cancelable: true,
            button: -1,
            clientX: 0,
            clientY: 0,
          }),
        );
      });
      assert.deepStrictEqual(opened, [[2, { x: 16, y: 60 }]]);
    });
  });

  test('aborts drag without dropping on pointercancel, window blur, or overlapping pointerdown and re-evaluates drop target after scroll', async () => {
    await withPointerDom(async ({ dom, render, listEl, pointerEvent }) => {
      const dropped: FilesDragPayload[] = [];
      const hits = {
        current: [makeHit(0, 0, 20), makeHit(1, 20, 20)],
      };
      const props: HarnessProps = {
        hits,
        looks: [fileLook('a.ts', 'unstaged'), fileLook('b.ts', 'staged')],
        dragScope: 'working-tree',
        onRow: () => undefined,
        onToggleFolder: () => undefined,
        onDrop: (payload) => dropped.push(payload),
        onDropAreaChange: () => undefined,
      };
      await render(props);

      await act(async () => {
        listEl().dispatchEvent(
          pointerEvent('pointerdown', { clientX: 40, clientY: 10 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointermove', { clientX: 40, clientY: 30 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointercancel', {
            clientX: 40,
            clientY: 30,
            buttons: 0,
          }),
        );
      });
      assert.deepStrictEqual(dropped, []);

      await act(async () => {
        listEl().dispatchEvent(
          pointerEvent('pointerdown', { clientX: 40, clientY: 10 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointermove', { clientX: 40, clientY: 30 }),
        );
        dom.window.dispatchEvent(new dom.window.Event('blur'));
        dom.window.dispatchEvent(
          pointerEvent('pointermove', {
            clientX: 40,
            clientY: 30,
            buttons: 0,
          }),
        );
      });
      assert.deepStrictEqual(dropped, []);

      await act(async () => {
        listEl().dispatchEvent(
          pointerEvent('pointerdown', { clientX: 40, clientY: 10 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointermove', { clientX: 40, clientY: 30 }),
        );
        listEl().dispatchEvent(
          pointerEvent('pointerdown', { clientX: 40, clientY: 30 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointerup', { clientX: 40, clientY: 30, buttons: 0 }),
        );
      });
      assert.deepStrictEqual(dropped, []);

      await act(async () => {
        listEl().dispatchEvent(
          pointerEvent('pointerdown', { clientX: 40, clientY: 10 }),
        );
        dom.window.dispatchEvent(
          pointerEvent('pointermove', { clientX: 40, clientY: 30 }),
        );
      });
      hits.current = [makeHit(0, 20, 20), makeHit(1, 0, 20)];
      await act(async () => {
        listEl().scrollTop = 20;
        listEl().dispatchEvent(new dom.window.Event('scroll'));
        dom.window.dispatchEvent(
          pointerEvent('pointerup', { clientX: 40, clientY: 30, buttons: 0 }),
        );
      });
      assert.deepStrictEqual(dropped, []);
    });
  });
});
