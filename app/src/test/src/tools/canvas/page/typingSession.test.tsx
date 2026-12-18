import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { JSDOM } from 'jsdom';
import { act, useRef } from 'react';
import { suite, test } from 'vitest';
import type {
  TextContext,
  TextUpdate,
} from '../../../../../lib/page/textContext';
import type { Typing } from '../../../../../tools/canvas/page/state';
import type { Caret } from '../../../../../tools/canvas/page/typing';
import { useTypingSession } from '../../../../../tools/canvas/page/typingSession';
import type { Board } from '../../../../../tools/canvas/shared/board';

class FakeEditContext implements TextContext {
  text: string;
  selectionStart: number;
  selectionEnd: number;
  selectionBounds: DOMRect | undefined;
  textUpdates = 0;
  selectionUpdates = 0;
  private readonly events = new EventEmitter();

  constructor(init: {
    readonly text: string;
    readonly selectionStart: number;
    readonly selectionEnd: number;
  }) {
    this.text = init.text;
    this.selectionStart = init.selectionStart;
    this.selectionEnd = init.selectionEnd;
  }

  updateText(rangeStart: number, rangeEnd: number, text: string): void {
    this.textUpdates += 1;
    this.text =
      this.text.slice(0, rangeStart) + text + this.text.slice(rangeEnd);
  }

  updateSelection(start: number, end: number): void {
    this.selectionUpdates += 1;
    this.selectionStart = start;
    this.selectionEnd = end;
  }

  updateControlBounds(): void {}

  updateSelectionBounds(bounds: DOMRect): void {
    this.selectionBounds = bounds;
  }

  updateCharacterBounds(): void {}

  characterBounds(): DOMRect[] {
    return [];
  }

  addEventListener: TextContext['addEventListener'] = (kind, listener) => {
    this.events.on(kind, listener);
  };

  removeEventListener: TextContext['removeEventListener'] = (
    kind,
    listener,
  ) => {
    this.events.off(kind, listener);
  };

  fireTextUpdate(
    updateRangeStart: number,
    updateRangeEnd: number,
    text: string,
    selectionStart: number,
    selectionEnd: number,
  ): void {
    this.updateText(updateRangeStart, updateRangeEnd, text);
    this.selectionStart = selectionStart;
    this.selectionEnd = selectionEnd;
    const event: TextUpdate = Object.assign(new Event('textupdate'), {
      updateRangeStart,
      updateRangeEnd,
      text,
      selectionStart,
      selectionEnd,
    });
    this.events.emit('textupdate', event);
  }
}

class FakeDOMRect {
  readonly right: number;
  readonly bottom: number;
  readonly x: number;
  readonly y: number;

  constructor(
    readonly left = 0,
    readonly top = 0,
    readonly width = 0,
    readonly height = 0,
  ) {
    this.x = left;
    this.y = top;
    this.right = left + width;
    this.bottom = top + height;
  }

  toJSON() {
    return {
      x: this.x,
      y: this.y,
      width: this.width,
      height: this.height,
      top: this.top,
      right: this.right,
      bottom: this.bottom,
      left: this.left,
    };
  }
}

suite('Canvas useTypingSession on CRLF text', () => {
  test('maps CRLF offsets cleanly between EditContext, selection bounds, and typed updates without splitting CRLF', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    let createdContext: FakeEditContext | undefined;
    function TrackedEditContext(init: {
      readonly text: string;
      readonly selectionStart: number;
      readonly selectionEnd: number;
    }) {
      const created = new FakeEditContext(init);
      createdContext = created;
      return created;
    }
    Object.defineProperty(dom.window, 'EditContext', {
      configurable: true,
      value: TrackedEditContext,
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      Node: dom.window.Node,
      Event: dom.window.Event,
      getComputedStyle: dom.window.getComputedStyle,
      DOMRect: FakeDOMRect,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const emitted: Caret[] = [];
      let placeFn: ReturnType<typeof useTypingSession> | undefined;

      function Harness({ typing }: { readonly typing: Typing }) {
        const ref = useRef<HTMLDivElement>(null);
        placeFn = useTypingSession(ref, typing, (caret) => emitted.push(caret));
        return <div ref={ref} />;
      }

      const unit = { width: 7, height: 18 };
      const crlf = 'ab\r\ncd';
      const board: Board = {
        nodes: [
          {
            id: 'note',
            type: 'text',
            text: crlf,
            x: 0,
            y: 0,
            width: 12 * unit.width,
            height: 6 * unit.height,
          },
        ],
        edges: [],
      };
      const initial: Typing = {
        id: 'note',
        text: crlf,
        anchor: 4,
        head: 4,
        session: 1,
      };
      const root = createRoot(main);
      await act(async () => {
        root.render(<Harness typing={initial} />);
        await Promise.resolve();
      });
      try {
        assert.ok(createdContext !== undefined);
        assert.strictEqual(createdContext.text, 'ab\ncd');
        assert.strictEqual(createdContext.selectionStart, 3);
        assert.strictEqual(createdContext.selectionEnd, 3);

        placeFn?.(
          board,
          {
            origin: { column: 0, row: 0 },
            cell: { width: 7, height: 18 },
            left: 0,
            top: 0,
            unit,
            widths: { char: 1, of: () => 1 },
          },
          initial,
          { left: 0, top: 0, width: 84, height: 108 },
        );
        assert.ok(createdContext.selectionBounds !== undefined);
        assert.deepStrictEqual(
          {
            left: createdContext.selectionBounds.left,
            top: createdContext.selectionBounds.top,
            width: createdContext.selectionBounds.width,
            height: createdContext.selectionBounds.height,
          },
          { left: 14, top: 36, width: 7, height: 18 },
        );

        await act(async () => {
          createdContext?.fireTextUpdate(3, 3, 'X', 4, 4);
          await Promise.resolve();
        });
        assert.deepStrictEqual(emitted, [
          { text: 'ab\r\nXcd', anchor: 5, head: 5, assoc: -1 },
        ]);

        const textUpdatesBeforeSync = createdContext.textUpdates;
        const selectionUpdatesBeforeSync = createdContext.selectionUpdates;
        await act(async () => {
          root.render(
            <Harness
              typing={{
                id: 'note',
                text: 'ab\nXcd',
                anchor: 4,
                head: 4,
                assoc: -1,
                session: 1,
              }}
            />,
          );
          await Promise.resolve();
        });
        assert.strictEqual(createdContext.text, 'ab\nXcd');
        assert.strictEqual(createdContext.selectionStart, 4);
        assert.strictEqual(createdContext.selectionEnd, 4);
        assert.strictEqual(createdContext.textUpdates, textUpdatesBeforeSync);
        assert.strictEqual(
          createdContext.selectionUpdates,
          selectionUpdatesBeforeSync,
        );
      } finally {
        await act(async () => {
          root.unmount();
          await Promise.resolve();
        });
      }
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) {
          Reflect.deleteProperty(globalThis, name);
        } else {
          Reflect.set(globalThis, name, value);
        }
      }
      dom.window.close();
    }
  });

  test('keeps EditContext text and selection in sync when singleLine strips newlines from a textupdate replacement', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    let createdContext: FakeEditContext | undefined;
    function TrackedEditContext(init: {
      readonly text: string;
      readonly selectionStart: number;
      readonly selectionEnd: number;
    }) {
      const created = new FakeEditContext(init);
      createdContext = created;
      return created;
    }
    Object.defineProperty(dom.window, 'EditContext', {
      configurable: true,
      value: TrackedEditContext,
    });
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      Node: dom.window.Node,
      Event: dom.window.Event,
      getComputedStyle: dom.window.getComputedStyle,
      DOMRect: FakeDOMRect,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const emitted: Caret[] = [];

      function SingleLineHarness({ typing }: { readonly typing: Typing }) {
        const ref = useRef<HTMLDivElement>(null);
        useTypingSession(ref, typing, (caret) => emitted.push(caret), true);
        return <div ref={ref} />;
      }

      const root = createRoot(main);
      await act(async () => {
        root.render(
          <SingleLineHarness
            typing={{
              id: 'group-1',
              text: 'abcd',
              anchor: 1,
              head: 3,
              session: 1,
            }}
          />,
        );
        await Promise.resolve();
      });
      try {
        assert.ok(createdContext !== undefined);
        assert.strictEqual(createdContext.text, 'abcd');

        await act(async () => {
          createdContext?.fireTextUpdate(1, 3, '\n', 2, 2);
          await Promise.resolve();
        });
        assert.strictEqual(createdContext.text, 'a d');
        assert.strictEqual(createdContext.selectionStart, 2);
        assert.strictEqual(createdContext.selectionEnd, 2);
        assert.deepStrictEqual(emitted.at(-1), {
          text: 'a d',
          anchor: 2,
          head: 2,
        });
      } finally {
        await act(async () => {
          root.unmount();
          await Promise.resolve();
        });
      }
    } finally {
      for (const [name, value] of Object.entries(saved)) {
        if (value === undefined) {
          Reflect.deleteProperty(globalThis, name);
        } else {
          Reflect.set(globalThis, name, value);
        }
      }
      dom.window.close();
    }
  });
});
