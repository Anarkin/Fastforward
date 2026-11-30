import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test, vi } from 'vitest';
import {
  blockAtTop,
  holdBlockAtTop,
  settleWait,
} from '../../../../../tools/viewer/page/previewPlace';

const blockHeight = 20;

function preview(blocks: number) {
  const { document } = new JSDOM('<!doctype html><div></div>').window;
  const scroller = document.createElement('div');
  const markdown = document.createElement('div');
  markdown.className = 'markdown';
  scroller.append(markdown);
  const place = { scrolled: 0, grown: 0, reads: 0, scale: 1, gap: 0, rows: 1 };
  Object.defineProperty(scroller, 'scrollTop', {
    get: () => place.scrolled,
    set: (top: number) => {
      place.scrolled = top;
    },
  });
  Object.defineProperty(scroller, 'scrollHeight', {
    get: () => blocks * blockHeight + place.grown,
  });
  scroller.getBoundingClientRect = () => rectOf(100, 400);
  for (let index = 0; index < blocks; index++) {
    const block = document.createElement('p');
    block.getBoundingClientRect = () => {
      place.reads++;
      const top =
        100 -
        place.scrolled +
        (place.gap + index * (blockHeight * place.rows + place.gap)) *
          place.scale +
        (index > 0 ? place.grown : 0);
      return rectOf(top, top + blockHeight * place.rows * place.scale);
    };
    markdown.append(block);
  }
  return { scroller, place };
}

function rectOf(top: number, bottom: number): DOMRect {
  return {
    top,
    bottom,
    left: 0,
    right: 100,
    width: 100,
    height: bottom - top,
    x: 0,
    y: top,
    toJSON: () => ({}),
  };
}

suite('The place of a Markdown preview', () => {
  test('finds the block at the top of a long preview reading a few blocks rather than every one, as it runs as the preview scrolls', () => {
    const { scroller, place } = preview(10_000);
    place.scrolled = 5000 + 7;
    place.reads = 0;

    assert.deepStrictEqual(blockAtTop(scroller), {
      block: 250,
      offset: 7,
      share: 7 / blockHeight,
    });
    assert.ok(place.reads < 40, `${place.reads} blocks read`);
  });

  test('comes back as far down the block it was at as before once the block is larger or smaller, as zoomed or after a restart at 100%, and as many pixels down it from a version that kept no share of it', () => {
    const { scroller, place } = preview(100);
    place.scrolled = 10 * blockHeight + 5;
    const kept = blockAtTop(scroller);
    const heldAt = (scale: number, at: { block?: number; offset: number }) => {
      place.scale = scale;
      holdBlockAtTop(
        scroller,
        at,
        () => {},
        () => () => {},
      )();
      return place.scrolled;
    };
    for (const scale of [3, 0.5, 1]) {
      assert.strictEqual(heldAt(scale, kept), (10 * blockHeight + 5) * scale);
    }
    assert.strictEqual(
      heldAt(2, { block: 10, offset: 5 }),
      10 * blockHeight * 2 + 5,
    );
  });

  test('comes back as far up the gap above a block as before once zoomed, the padding above the first one too, though its text wraps onto more rows', () => {
    for (const block of [0, 10]) {
      const { scroller, place } = preview(100);
      place.gap = 10;
      place.scrolled = 10 + block * (blockHeight + 10) - 4;
      const kept = blockAtTop(scroller);
      place.scale = 3;
      place.rows = 4;
      holdBlockAtTop(
        scroller,
        kept,
        () => {},
        () => () => {},
      )();
      assert.strictEqual(
        place.scrolled,
        (10 + block * (4 * blockHeight + 10) - 4) * 3,
      );
    }
  });

  test('lets go once something else scrolls it, as a match found or its scrollbar dragged, telling where it had held it, as the next zoom went back there, and goes on as what is above it grows and scrolls it', () => {
    const { scroller, place } = preview(100);
    const window = scroller.ownerDocument.defaultView;
    assert.ok(window);
    const held: unknown[] = [];
    let changed: (() => void) | undefined;
    holdBlockAtTop(
      scroller,
      { block: 10, offset: 5 },
      (at) => held.push(at),
      (_element, onChange) => {
        changed = onChange;
        return () => {};
      },
    );
    const at = 10 * blockHeight + 5;
    scroller.dispatchEvent(new window.Event('scroll'));
    assert.deepStrictEqual(held, []);

    place.grown = 300;
    place.scrolled = at + 290;
    scroller.dispatchEvent(new window.Event('scroll'));
    assert.deepStrictEqual(held, []);
    changed?.();
    assert.strictEqual(place.scrolled, at + 300);

    place.scrolled = 1000;
    scroller.dispatchEvent(new window.Event('scroll'));
    assert.deepStrictEqual(held, [{ top: at + 300, left: 0 }]);
    changed?.();
    assert.strictEqual(place.scrolled, 1000);
  });

  test('keeps the block it comes back to at the top while what is above it grows, as images and diagrams lay out, until the preview settles or is scrolled by hand', () => {
    vi.useFakeTimers();
    try {
      const { scroller, place } = preview(100);
      let changed: (() => void) | undefined;
      let done = 0;
      holdBlockAtTop(
        scroller,
        { block: 10, offset: 5 },
        () => done++,
        (_element, onChange) => {
          changed = onChange;
          return () => {
            changed = undefined;
          };
        },
      );
      assert.strictEqual(place.scrolled, 10 * blockHeight + 5);

      place.grown = 300;
      changed?.();
      assert.strictEqual(place.scrolled, 10 * blockHeight + 300 + 5);
      vi.advanceTimersByTime(settleWait);
      assert.strictEqual(done, 1);
      place.grown = 600;
      changed?.();
      assert.strictEqual(place.scrolled, 10 * blockHeight + 300 + 5);

      const again = preview(100);
      let doneAgain = 0;
      holdBlockAtTop(
        again.scroller,
        { block: 10, offset: 5 },
        () => doneAgain++,
        () => () => {},
      );
      const window = again.scroller.ownerDocument.defaultView;
      assert.ok(window);
      again.scroller.dispatchEvent(new window.Event('wheel'));
      assert.strictEqual(doneAgain, 1);
    } finally {
      vi.useRealTimers();
    }
  });
});
