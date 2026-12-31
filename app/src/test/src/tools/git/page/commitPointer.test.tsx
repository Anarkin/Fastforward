import * as assert from 'node:assert';
import { act, useRef } from 'react';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import {
  useCommitPointer,
  type Tipped,
} from '../../../../../tools/git/page/commitPointer';
import type { RowHit } from '../../../../../tools/git/page/commitHits';
import type { GraphRow } from '../../../../../tools/git/shared/protocol';
import { createGitStore, GitStore } from '../../../../../tools/git/page/store';
import { renderIn } from '../../../../helpers/componentFixtures';
import { strings } from '../../../../../lib/shared/strings';

suite('Commit pointer tooltip lifecycle', () => {
  test('updates stale hover tips when state changes at the same hitKey and clears on merge click, resize, and resetKey', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    const { window } = dom;
    const observers: (() => void)[] = [];
    const globals = {
      window,
      document: window.document,
      Element: window.Element,
      HTMLElement: window.HTMLElement,
      PointerEvent: window.MouseEvent,
      ResizeObserver: class {
        private readonly callback: () => void;
        constructor(callback: () => void) {
          this.callback = callback;
          observers.push(callback);
        }
        observe() {}
        disconnect() {}
      },
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = window.document.querySelector('main');
      assert.ok(main);
      const store = createGitStore(() => undefined);
      const tipRef: { current: Tipped | undefined } = { current: undefined };
      let listElement: HTMLDivElement | null = null;
      let graphRow: GraphRow = {
        lane: 0,
        color: 0,
        lines: [],
        merge: 'collapsed',
        hidden: 3,
      };
      const rowHit: RowHit = {
        index: 0,
        top: 0,
        height: 24,
        subjectLeft: 30,
        lineWidth: 200,
        merge: { left: 10, top: 4, width: 16, height: 16 },
        bubbles: [],
      };
      const hitsRef: { current: readonly RowHit[] } = { current: [rowHit] };

      function Probe({ resetKey }: { resetKey: string }) {
        const list = useRef<HTMLDivElement>(null);
        const spacer = useRef<HTMLDivElement>(null);
        const pointer = useCommitPointer({
          list,
          spacer,
          hits: hitsRef,
          hashOf: () => 'a'.repeat(40),
          graphOf: () => graphRow,
          stashes: new Set(),
          resetKey,
        });
        tipRef.current = pointer.tipped;
        return (
          <div
            ref={(el) => {
              list.current = el;
              listElement = el;
            }}
            onClick={pointer.onClick}
          >
            <div ref={spacer} />
          </div>
        );
      }

      const root = createRoot(main);
      const mount = async (resetKey: string) => {
        await act(async () => {
          renderIn(
            root,
            <GitStore value={store}>
              <Probe resetKey={resetKey} />
            </GitStore>,
          );
        });
      };

      await mount('k1');
      assert.ok(listElement !== null);
      const listEl: HTMLDivElement = listElement;
      const moveOverMerge = async () => {
        await act(async () => {
          listEl.dispatchEvent(
            new window.MouseEvent('pointermove', {
              bubbles: true,
              clientX: 15,
              clientY: 10,
            }),
          );
        });
      };

      const readTip = () => tipRef.current;

      await moveOverMerge();
      assert.strictEqual(
        readTip()?.said['data-tip'],
        strings.commits.merged(3),
      );

      graphRow = {
        lane: 0,
        color: 0,
        lines: [],
        merge: 'expanded',
      };
      await moveOverMerge();
      assert.strictEqual(
        readTip()?.said['data-tip'],
        strings.commits.collapseMerge,
      );

      await act(async () => {
        listEl.dispatchEvent(
          new window.MouseEvent('click', {
            bubbles: true,
            clientX: 15,
            clientY: 10,
          }),
        );
      });
      assert.strictEqual(readTip(), undefined);

      await moveOverMerge();
      assert.strictEqual(
        readTip()?.said['data-tip'],
        strings.commits.collapseMerge,
      );
      await act(async () => {
        observers.at(-1)?.();
      });
      assert.strictEqual(readTip(), undefined);

      await moveOverMerge();
      assert.strictEqual(
        readTip()?.said['data-tip'],
        strings.commits.collapseMerge,
      );
      await mount('k2');
      assert.strictEqual(readTip(), undefined);

      await act(async () => {
        root.unmount();
      });
    } finally {
      Object.assign(globalThis, saved);
    }
  });
});
