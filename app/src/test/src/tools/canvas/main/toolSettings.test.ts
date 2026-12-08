import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { canvas, CanvasPage, gate, type Gates } from './canvasToolFixtures';

suite('Canvas tool settings', () => {
  test('tells every page whether the grid is shown on ready, on settings reload and immediately when a page toggles it, ignoring stale overlapping writes and rolling back every page if saving fails', async () => {
    const gates: Gates = { saves: 0 };
    const { tool, page, pages } = canvas({}, {}, [], gates);
    const other = new CanvasPage();
    pages.push(other);

    tool.ready(page);
    assert.deepStrictEqual(page.messages, [
      { type: 'settings', showGrid: false },
    ]);

    gates.showGrid = true;
    tool.reloadSettings();
    assert.deepStrictEqual(
      [page.messages.at(-1), other.messages.at(-1)],
      [
        { type: 'settings', showGrid: true },
        { type: 'settings', showGrid: true },
      ],
    );

    const firstWrite = gate();
    gates.saveShowGrid = (shown) => {
      gates.showGrid = shown;
      return firstWrite.closed;
    };
    const pageBeforeToggle = page.messages.length;
    const otherBeforeToggle = other.messages.length;
    const toggling = tool.receive(page, { type: 'showGrid', shown: false });
    assert.deepStrictEqual(page.messages.slice(pageBeforeToggle), []);
    assert.deepStrictEqual(other.messages.slice(otherBeforeToggle), [
      { type: 'settings', showGrid: false },
    ]);
    firstWrite.open();
    await toggling;
    assert.deepStrictEqual(page.messages.slice(pageBeforeToggle), []);
    assert.deepStrictEqual(other.messages.slice(otherBeforeToggle), [
      { type: 'settings', showGrid: false },
    ]);

    const slowWrite = gate();
    const fastWrite = gate();
    let calls = 0;
    gates.saveShowGrid = (shown) => {
      gates.showGrid = shown;
      const current = ++calls;
      return current === 1 ? slowWrite.closed : fastWrite.closed;
    };
    const pageBeforeOverlap = page.messages.length;
    const otherBeforeOverlap = other.messages.length;
    const first = tool.receive(page, { type: 'showGrid', shown: true });
    const second = tool.receive(page, { type: 'showGrid', shown: false });
    assert.deepStrictEqual(other.messages.slice(otherBeforeOverlap), [
      { type: 'settings', showGrid: true },
      { type: 'settings', showGrid: false },
    ]);
    slowWrite.open();
    await first;
    fastWrite.open();
    await second;
    assert.deepStrictEqual(page.messages.slice(pageBeforeOverlap), []);
    assert.deepStrictEqual(other.messages.slice(otherBeforeOverlap), [
      { type: 'settings', showGrid: true },
      { type: 'settings', showGrid: false },
    ]);

    const beforeInvalid = page.messages.length;
    const otherBeforeInvalid = other.messages.length;
    await tool.receive(page, { type: 'showGrid', shown: 'yes' });
    assert.strictEqual(page.messages.length, beforeInvalid);
    assert.strictEqual(other.messages.length, otherBeforeInvalid);

    const failingWrite = gate();
    gates.saveShowGrid = (shown) => {
      const previous = gates.showGrid ?? false;
      gates.showGrid = shown;
      return failingWrite.closed.then(() => {
        gates.showGrid = previous;
        throw new Error('disk full');
      });
    };
    const pageBeforeFail = page.messages.length;
    const otherBeforeFail = other.messages.length;
    const failing = tool.receive(page, { type: 'showGrid', shown: true });
    assert.deepStrictEqual(page.messages.slice(pageBeforeFail), []);
    assert.deepStrictEqual(other.messages.slice(otherBeforeFail), [
      { type: 'settings', showGrid: true },
    ]);
    failingWrite.open();
    await assert.rejects(() => failing, /disk full/);
    assert.deepStrictEqual(page.messages.slice(pageBeforeFail), [
      { type: 'settings', showGrid: false },
    ]);
    assert.deepStrictEqual(other.messages.slice(otherBeforeFail), [
      { type: 'settings', showGrid: true },
      { type: 'settings', showGrid: false },
    ]);
  });
});
