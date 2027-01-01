import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import { app, kinds, page, sharedEveryToolApp } from './everyToolAppFixtures';
import { screenshotDiff } from './screenshotDiff';
import { settledLooks, showTab, sizedWindow } from './tabReturns';
import {
  onceDrawn,
  onceTwoFramesDrawn,
  untilDrawnSettled,
  untilSettled,
} from './waits';

interface TextView {
  readonly tab: number;
  readonly rows: string;
  readonly scroller: string;
}

const textViews: Readonly<Record<string, TextView>> = {
  viewer: {
    tab: kinds.indexOf('viewer'),
    rows: '.viewer-rows .cell-rows',
    scroller: '.viewer-sideways',
  },
  editor: {
    tab: kinds.indexOf('editor'),
    rows: '.editor-cells',
    scroller: '.editor-scroller',
  },
  diff: {
    tab: kinds.indexOf('diff'),
    rows: '.compare-view .diff-cells',
    scroller: '.compare-view .virtual-rows',
  },
};

const zoomed = async () =>
  Number(
    ((await page.locator('.zoom-percent').textContent()) ?? '').replace(
      '%',
      '',
    ),
  );

const zoomedTo = (accepted: (percent: number) => boolean, what: string) =>
  waitFor(async () => accepted(await zoomed()), what);

const topRow = ({ rows, scroller }: TextView) =>
  page.evaluate(
    ([hosts, view]) => {
      const top = document.querySelector(view)?.getBoundingClientRect().top;
      const seen = [...document.querySelectorAll<HTMLElement>(hosts)]
        .map((host) => host.seenRows?.() ?? [])
        .find((each) => each.length > 0)
        ?.toSorted((one, other) => one.top - other.top);
      const first = seen?.find(
        (row) => top !== undefined && row.top + row.height > top + 1,
      );
      return first === undefined || top === undefined
        ? undefined
        : {
            text: first.text.slice(0, 6),
            off: Math.abs(Math.round((first.top - top) * devicePixelRatio)),
            advance: Math.round(first.advance * devicePixelRatio),
          };
    },
    [rows, scroller] as const,
  );

const drawnTopRow = async (view: TextView) => ({
  drew: await onceDrawn(page),
  value: await topRow(view),
});

const resetZoom = async () => {
  await page.keyboard.press('ControlOrMeta+0');
  await zoomedTo((percent) => percent === 100, 'the zoom reset');
};

const pressTimes = async (keys: string, times: number) => {
  for (let pressed = 0; pressed < times; pressed++) {
    await page.keyboard.press(keys);
  }
};

const button = (title: string) =>
  page.getByRole('button', { name: title, exact: true });

const focused = () => page.evaluate(() => document.activeElement?.className);

const barSeen = async () =>
  page.locator('.zoom-control').evaluate((control) => {
    const box = control.getBoundingClientRect();
    const room = control.parentElement?.getBoundingClientRect();
    return room === undefined || box.top >= room.bottom - 1
      ? 'hidden'
      : box.left >= room.left && box.right <= innerWidth
        ? 'whole'
        : 'cut';
  });

const alike = async (
  what: string,
  cursor: string,
  clip: { x: number; y: number; width: number; height: number },
) => {
  const shown = (visibility: string) =>
    page.locator(cursor).evaluate((element, value) => {
      if (element instanceof HTMLElement) {
        element.style.visibility = value;
      }
    }, visibility);
  const inspect = () =>
    page.locator(cursor).evaluate((element) => {
      if (!(element instanceof HTMLElement)) {
        return null;
      }
      const rect = element.getBoundingClientRect();
      const computed = getComputedStyle(element);
      const active = document.activeElement;
      return {
        left: element.style.left,
        clipPath: element.style.clipPath,
        parentClipPath: element.parentElement?.style.clipPath,
        opacity: computed.opacity,
        animation: computed.animationName,
        dpr: devicePixelRatio,
        rect: {
          left: rect.left,
          top: rect.top,
          width: rect.width,
          height: rect.height,
        },
        input:
          active instanceof HTMLInputElement
            ? {
                scrollLeft: active.scrollLeft,
                selectionStart: active.selectionStart,
                selectionEnd: active.selectionEnd,
              }
            : null,
      };
    });
  try {
    await shown('visible');
    await onceTwoFramesDrawn(page);
    const before = await page.screenshot({ clip, animations: 'disabled' });
    await shown('hidden');
    await onceTwoFramesDrawn(page);
    const without = await page.screenshot({ clip, animations: 'disabled' });
    if (before.equals(without)) {
      return;
    }
    const diff = screenshotDiff(before, without);
    if (!diff.sizeMismatch && diff.changed === 0) {
      return;
    }
    const afterDetails = await inspect();
    const hiddenAgain = await page.screenshot({ clip, animations: 'disabled' });
    await shown('visible');
    await onceTwoFramesDrawn(page);
    const visibleAgain = await page.screenshot({
      clip,
      animations: 'disabled',
    });
    assert.fail(
      `${what} (${JSON.stringify({
        clip,
        diff,
        recheck: {
          hiddenDiff: screenshotDiff(without, hiddenAgain),
          visibleDiff: screenshotDiff(visibleAgain, without),
        },
        after: afterDetails,
        sizes: [before.length, without.length],
      })})`,
    );
  } finally {
    await page
      .evaluate((selector) => {
        const element = document.querySelector(selector);
        if (element instanceof HTMLElement) {
          element.style.visibility = '';
        }
      }, cursor)
      .catch(() => undefined);
  }
};

suite('App zoom', () => {
  sharedEveryToolApp();

  for (const [kind, view] of Object.entries(textViews)) {
    test(`zooms the text of the ${kind} a device pixel of the width of a cell a press, its rows whole, and back to where it was, the row on top kept on top from the least zoom to the most`, async () => {
      await showTab(page, view.tab);
      await settledLooks(page);
      const box = await page.locator(view.scroller).first().boundingBox();
      assert.ok(box !== null, kind);
      await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
      await page.mouse.wheel(0, 1500);
      const before = await untilDrawnSettled(
        () => drawnTopRow(view),
        `${kind} scrolled`,
      );
      assert.ok(before !== undefined, kind);
      const least = Math.max(2, Math.ceil(before.advance / 2));
      for (const [keys, advance] of [
        ['ControlOrMeta+Minus', least],
        ['ControlOrMeta+Equal', before.advance * 3],
      ] as const) {
        await pressTimes(keys, before.advance * 3);
        const now = await untilDrawnSettled(
          () => drawnTopRow(view),
          `${kind} zoomed`,
          {
            accepted: (row) => row?.advance === advance,
          },
        );
        assert.deepStrictEqual(now, { ...before, off: 0, advance }, kind);
      }
      await resetZoom();
      assert.deepStrictEqual(
        await untilDrawnSettled(() => drawnTopRow(view), `${kind} reset`),
        before,
        kind,
      );
    });
  }

  for (const [kind, view] of Object.entries(textViews)) {
    test(`is back at the end of the ${kind} as it was once zoomed all the way out, where more rows fit than are left below it, and reset`, async () => {
      await showTab(page, view.tab);
      await settledLooks(page);
      const box = await page.locator(view.scroller).first().boundingBox();
      assert.ok(box !== null, kind);
      await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
      for (let turns = 0; turns < 12; turns++) {
        await page.mouse.wheel(0, 3000);
      }
      const before = await untilDrawnSettled(
        () => drawnTopRow(view),
        `${kind} at its end`,
      );
      assert.ok(before !== undefined, kind);
      for (let steps = 0; steps < before.advance; steps++) {
        await page.keyboard.press('ControlOrMeta+Minus');
        await untilDrawnSettled(() => drawnTopRow(view), `${kind} a step out`);
      }
      await resetZoom();
      assert.deepStrictEqual(
        await untilDrawnSettled(
          () => drawnTopRow(view),
          `${kind} reset at its end`,
        ),
        before,
        kind,
      );
    });
  }

  test('zooms every tool with text, a Markdown preview and the canvas by the wheel with Mod and by the buttons of its status alike, and not the lists of the commander nor the settings', async () => {
    for (const [tab, kind] of kinds.entries()) {
      await showTab(page, tab);
      await settledLooks(page);
      if (kind === 'commander' || kind === 'settings') {
        assert.strictEqual(
          await page.locator('.zoom-control').count(),
          0,
          kind,
        );
        continue;
      }
      if (kind === 'git') {
        continue;
      }
      const body = page
        .locator(
          '.viewer-body, .viewer-preview, .editor-scroller, .diff-view, .board-body, .terminal-screen',
        )
        .first();
      const box = await body.boundingBox();
      assert.ok(box !== null, kind);
      await page.mouse.move(box.x + box.width / 3, box.y + box.height / 2);
      await page.keyboard.down('ControlOrMeta');
      await page.mouse.wheel(0, -100);
      await zoomedTo((percent) => percent > 100, `${kind} zoomed in`);
      await page.mouse.wheel(0, 100);
      await zoomedTo((percent) => percent === 100, `${kind} zoomed out`);
      await page.keyboard.up('ControlOrMeta');
      await button(strings.common.zoomOut).click();
      await zoomedTo((percent) => percent < 100, `${kind} by its ‹`);
      await button(strings.common.zoomIn).click();
      await zoomedTo((percent) => percent === 100, `${kind} by its ›`);
    }
  });

  test('keeps the zoom of each tab while others are shown, and zooms no other with it', async () => {
    const { viewer, editor } = textViews;
    assert.ok(viewer !== undefined && editor !== undefined);
    await showTab(page, viewer.tab);
    await settledLooks(page);
    await pressTimes('ControlOrMeta+Equal', 3);
    await zoomedTo((percent) => percent > 100, 'the viewer zoomed');
    const kept = await zoomed();
    await showTab(page, editor.tab);
    await settledLooks(page);
    assert.strictEqual(await zoomed(), 100);
    await showTab(page, viewer.tab);
    await settledLooks(page);
    assert.strictEqual(await zoomed(), kept);
    await resetZoom();
  });

  test('leaves the keyboard where it is as its buttons are clicked, one that can zoom no further too, and keeps the button at the end in place across zoom steps', async () => {
    const { editor } = textViews;
    assert.ok(editor !== undefined);
    await showTab(page, editor.tab);
    await settledLooks(page);
    await page.locator('.editor-content').focus();
    const lefts = async () => [
      (await button(strings.common.zoomOut).boundingBox())?.x,
      (await button(strings.common.zoomIn).boundingBox())?.x,
    ];
    const before = { focused: await focused(), lefts: await lefts() };
    await button(strings.common.zoomIn).click();
    assert.strictEqual(await focused(), before.focused);
    await zoomedTo((percent) => percent > 100, 'zoomed in before reset click');
    await button(strings.common.resetZoom).click();
    await zoomedTo((percent) => percent === 100, 'reset by clicking percent');
    assert.strictEqual(await focused(), before.focused);
    await button(strings.common.zoomIn).click();
    assert.strictEqual(await focused(), before.focused);
    for (const [keys, title] of [
      ['ControlOrMeta+Minus', strings.common.zoomOut],
      ['ControlOrMeta+Equal', strings.common.zoomIn],
    ] as const) {
      await pressTimes(keys, 60);
      await waitFor(
        () => button(title).isDisabled(),
        `${title} at the end of the zoom`,
      );
      const box = await button(title).boundingBox();
      assert.ok(box !== null);
      await page.mouse.click(box.x + box.width / 2, box.y + box.height / 2);
      assert.strictEqual(await focused(), before.focused);
      const current = await lefts();
      assert.deepStrictEqual(current, before.lefts);
    }
    await resetZoom();
  });

  test('cuts the cursor of the editor at its line numbers as its text is once scrolled sideways, at 100% and zoomed, and that of a text box at the edges of the box, rather than drawing them over what stands beside', async () => {
    const { editor } = textViews;
    assert.ok(editor !== undefined);
    await showTab(page, editor.tab);
    await settledLooks(page);
    await page.locator('.editor-content').focus();
    await page.keyboard.press('ControlOrMeta+Home');
    for (const times of [0, 5]) {
      await pressTimes('ControlOrMeta+Equal', times);
      await untilDrawnSettled(() => drawnTopRow(editor), 'the editor zoomed');
      for (const columns of [1, 2, 4, 8]) {
        const room = await page
          .locator(editor.scroller)
          .evaluate((scroller, across) => {
            const row = document
              .querySelector<HTMLElement>('.editor-cells')
              ?.seenRows?.()[0];
            scroller.scrollLeft = across * (row?.advance ?? 0);
            const box = scroller.getBoundingClientRect();
            return {
              x: box.left,
              y: box.top,
              width: (row?.left ?? box.left) - box.left,
              height: 3 * (row?.height ?? 0),
              scrolled: scroller.scrollLeft,
            };
          }, columns);
        assert.ok(room.scrolled > 0, 'the editor scrolled sideways');
        await untilSettled(
          () =>
            page
              .locator(editor.scroller)
              .evaluate((scroller) => scroller.scrollLeft),
          'the editor at rest',
        );
        const { x, y, height } = room;
        const margin = await page
          .locator('.editor-content')
          .evaluate((content) =>
            parseFloat(getComputedStyle(content).marginLeft),
          );
        await alike(
          `${columns} columns at ${await zoomed()}%`,
          '.editor-cursor-primary',
          { x, y, width: Math.floor(margin), height },
        );
      }
      await page
        .locator(editor.scroller)
        .evaluate((scroller) => scroller.scrollTo({ left: 0 }));
    }
    await resetZoom();
    await untilDrawnSettled(() => drawnTopRow(editor), 'the editor reset');

    await page.keyboard.press('ControlOrMeta+F');
    const field = page.locator('.editor .search-box-input').first();
    await field.fill('adam and eve '.repeat(20));
    await waitFor(
      async () =>
        (await page.locator('.editor .search-count').textContent()) ===
        strings.find.noResults,
      'the find count to settle',
    );
    await field.press(
      process.platform === 'darwin' ? 'Meta+ArrowLeft' : 'Home',
    );
    const box = await field.evaluate((input: HTMLInputElement) => {
      input.setSelectionRange(0, 0);
      input.scrollLeft = 12;
      input.dispatchEvent(new Event('scroll'));
      const edge = input.getBoundingClientRect();
      return {
        x: edge.left - 30,
        y: edge.top,
        width: 30,
        height: edge.height,
        scrolled: input.scrollLeft,
        caret: input.selectionStart,
      };
    });
    assert.strictEqual(box.caret, 0, 'the text box caret at start');
    assert.ok(box.scrolled > 0, 'the text box scrolled');
    await waitFor(
      () =>
        page.locator('.text-cursor').evaluate((element, scrolled) => {
          if (!(element instanceof HTMLElement)) {
            return false;
          }
          const parts = element.style.clipPath
            .replace(/^inset\(|\)$/g, '')
            .trim()
            .split(/\s+/);
          return (
            parts.length === 4 &&
            parseFloat(parts[3]) >= Math.max(1, scrolled - 1)
          );
        }, box.scrolled),
      'the text cursor to clip at the scrolled edge',
    );
    await onceTwoFramesDrawn(page);
    const { scrolled: _, caret: __, ...clip } = box;
    await alike('the text box', '.text-cursor', clip);
    await field.fill('');
    await page.keyboard.press('Escape');
  });

  test('shows its control whole or, where its bar has no room for it, not at all, rather than cut by the edge of the window', async () => {
    const { viewer } = textViews;
    assert.ok(viewer !== undefined);
    await showTab(page, viewer.tab);
    const widths: (readonly [number, string])[] = [];
    let wider = Number.POSITIVE_INFINITY;
    for (const width of [1000, 800, 600, 500]) {
      await app.evaluate(({ BrowserWindow }, wide) => {
        for (const window of BrowserWindow.getAllWindows()) {
          window.setContentSize(wide, 600);
        }
      }, width);
      const [wide, shown] = await untilSettled(
        async () =>
          [await page.evaluate(() => innerWidth), await barSeen()] as const,
        `the bar of a window about ${width} wide laid out`,
        { accepted: ([now]) => now < wider },
      );
      wider = wide;
      widths.push([width, shown]);
    }
    await sizedWindow(app);
    assert.deepStrictEqual(
      widths.filter(([, shown]) => shown === 'cut'),
      [],
    );
    assert.strictEqual(widths[0]?.[1], 'whole');
  });
});
