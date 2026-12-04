import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { cellReportWithin } from '../../../../shell/page/cellGridReport';

suite('Cell grid of the window', () => {
  test('tells the cell and the screen of the terminal in device pixels, the same in every tab, so the window is sized to whole cells whatever tool it shows, and the page they were laid out in, so the room around the screen is taken from the page it was measured in though the window was sized again before the report reached it', () => {
    assert.deepStrictEqual(
      cellReportWithin(
        { width: 1386.4, height: 760 },
        { width: 7.2, height: 17.6 },
        { width: 1413.6, height: 831.2 },
        1.25,
      ),
      {
        cell: { width: 9, height: 22 },
        screen: { width: 1733, height: 950 },
        page: { width: 1767, height: 1039 },
      },
    );
  });

  test('tells the page in the device pixels of its visual viewport, which tell apart two windows a device pixel apart at 125% though the page of both is 1294 CSS pixels wide, as the room taken from those CSS pixels was a pixel less for one of the two screens, and a window opened at 125% was fitted a pixel wider and narrower again on and on', () => {
    assert.deepStrictEqual(
      [
        cellReportWithin(
          { width: 1260, height: 651.2 },
          { width: 7.2, height: 17.6 },
          { width: 1293.6, height: 726.4 },
          1.25,
        )?.page,
        cellReportWithin(
          { width: 1260.8, height: 651.2 },
          { width: 7.2, height: 17.6 },
          { width: 1294.4, height: 726.4 },
          1.25,
        )?.page,
      ],
      [
        { width: 1617, height: 908 },
        { width: 1618, height: 908 },
      ],
    );
  });

  test('tells nothing while the page has laid out no cell yet, as no grid could be fitted to one', () => {
    assert.strictEqual(
      cellReportWithin(
        { width: 1386.4, height: 760 },
        { width: 0, height: 17.6 },
        { width: 1414, height: 831 },
        1.25,
      ),
      undefined,
    );
  });
});
