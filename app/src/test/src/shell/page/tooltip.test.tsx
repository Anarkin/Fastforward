import * as assert from 'node:assert';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import { Tooltip } from '../../../../shell/page/tooltip';
import { createShellStore } from '../../../../shell/page/store';
import { withStores } from '../../../helpers/componentFixtures';
import { mounted } from '../../../helpers/mounted';

suite('Tooltip', () => {
  test('waits as long as the settings in the store say for a pointer that comes before the page has rendered them, as a page reloaded under load is pointed at before its effects have run', async () => {
    const store = createShellStore(() => undefined);
    const shown: boolean[] = [];
    try {
      await mounted(
        withStores(
          <>
            <button id="wrap" data-tip="Wrap" />
            <Tooltip />
          </>,
          { shell: store },
        ),
        (main, window) => {
          const button = main.querySelector('#wrap');
          vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
          act(() => {
            store.getState().receive({
              type: 'hints',
              tipDelay: 10_000,
              characterTipDelay: 0,
              noticeTimes: store.getState().noticeTimes,
            });
            button?.dispatchEvent(
              new window.MouseEvent('pointerover', { bubbles: true }),
            );
          });
          for (const step of [1000, 9000]) {
            act(() => {
              vi.advanceTimersByTime(step);
            });
            shown.push(main.querySelector('.card.tip') !== null);
          }
        },
      );
    } finally {
      vi.useRealTimers();
    }
    assert.deepStrictEqual(shown, [false, true]);
  });
});
