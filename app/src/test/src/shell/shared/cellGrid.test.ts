import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { cellReportOf, gridAround } from '../../../../shell/shared/cellGrid';

const report = {
  cell: { width: 9, height: 22 },
  screen: { width: 1710, height: 1056 },
  page: { width: 1744, height: 1107 },
};

suite('Cell grid', () => {
  test('takes the cell and the screen of the terminal the page reports, and the page they were laid out in, in whole device pixels', () => {
    assert.deepStrictEqual(cellReportOf(report), report);
  });

  test('refuses what is no report, as the page is not trusted: no cell, a cell of no pixels or of a part of one, a screen of no pixels, a size past any screen, no page or a page of a part of a pixel, or none at all', () => {
    for (const refused of [
      undefined,
      null,
      'report',
      { cell: report.cell },
      { ...report, cell: { width: 0, height: 22 } },
      { ...report, cell: { width: 9.5, height: 22 } },
      { ...report, screen: { width: 0, height: 1056 } },
      { ...report, screen: { width: 1710, height: 70_000 } },
      { ...report, cell: { width: '9', height: 22 } },
      { cell: report.cell, screen: report.screen },
      { ...report, page: { width: 1744.5, height: 1107 } },
    ]) {
      assert.strictEqual(
        cellReportOf(refused),
        undefined,
        JSON.stringify(refused),
      );
    }
  });

  test('takes the room around the screen from the page it was laid out in, which Chromium lays out to a whole CSS pixel rounded up, a device pixel larger than its window at 125% but where the window is a multiple of 5 pixels, and none from a screen larger than its page', () => {
    assert.deepStrictEqual(gridAround(report), {
      cell: report.cell,
      around: { width: 34, height: 51 },
      scale: 1,
    });
    assert.deepStrictEqual(
      gridAround({ ...report, page: { width: 1745, height: 1108 } }, 1.25),
      {
        cell: report.cell,
        around: { width: 1745 - 1710, height: 1108 - 1056 },
        scale: 1.25,
      },
    );
    assert.strictEqual(
      gridAround({ ...report, page: { width: 1700, height: 1107 } }),
      undefined,
    );
  });

  test('takes the same room from a report that reaches the window once it was sized again as from one of its new size, rather than from the new size of the window and a screen laid out at the old one, which fitted a window moved to a tab at 175% three cells wider than the size every other window was asked for, its sideways scrollbar showing another place', () => {
    const cell = { width: 12, height: 32 };
    assert.deepStrictEqual(
      [
        gridAround(
          {
            cell,
            screen: { width: 1656, height: 832 },
            page: { width: 1715, height: 965 },
          },
          1.75,
        ),
        gridAround(
          {
            cell,
            screen: { width: 1690, height: 1092 },
            page: { width: 1749, height: 1225 },
          },
          1.75,
        ),
      ],
      [
        { cell, around: { width: 59, height: 133 }, scale: 1.75 },
        { cell, around: { width: 59, height: 133 }, scale: 1.75 },
      ],
    );
  });
});
