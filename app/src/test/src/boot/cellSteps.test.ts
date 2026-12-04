import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { resting } from '../../../boot/cellSteps';

const windowIn = (state: {
  readonly minimized?: boolean;
  readonly maximized?: boolean;
  readonly fullScreen?: boolean;
  readonly destroyed?: boolean;
}) => ({
  isMinimized: () => state.minimized === true,
  isMaximized: () => state.maximized === true,
  isFullScreen: () => state.fullScreen === true,
  isDestroyed: () => state.destroyed === true,
});

suite('Cell steps', () => {
  test('fits only a window at rest to whole cells, not one maximized, in full screen, closed or minimized, as Windows gives a minimized window a client area of no pixels, which a fit would take up to the least size the window allows', () => {
    assert.deepStrictEqual(
      [
        resting(windowIn({})),
        resting(windowIn({ maximized: true })),
        resting(windowIn({ fullScreen: true })),
        resting(windowIn({ destroyed: true })),
        resting(windowIn({ minimized: true })),
      ],
      [true, false, false, false, false],
    );
  });
});
