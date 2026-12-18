import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { createTerminalStore } from '../../../../../tools/terminal/page/store';
import { until } from '../../../../helpers/fixtures';
import { launchIn, terminal, work } from './toolFixtures';

suite('Terminal hardening regressions', () => {
  test('recovers cleanly when shell launch rejects so the tab reports exited and can restart', async () => {
    let shouldFail = true;
    const { tool, page, errors, ptys, send } = terminal([], {
      launch: (folder) =>
        shouldFail
          ? Promise.reject(new Error('shell integration failed'))
          : Promise.resolve(launchIn(folder)),
    });

    await tool.show(page, work);
    await send({ type: 'open', tab: '1', columns: 80, rows: 24 });

    assert.strictEqual(errors.length, 1);
    const screens = page.of('screen');
    assert.strictEqual(screens.length, 1);
    assert.strictEqual(screens[0]?.exited, true);

    shouldFail = false;
    await send({ type: 'restart', tab: '1' });
    await until(() => page.of('screen').length > 1);
    assert.strictEqual(ptys.spawned.length, 1);
    assert.strictEqual(page.of('screen').at(-1)?.exited, false);
  });

  test('persists and restores open Find state across tab views and cleans it on closed', () => {
    const savedViews = new Map<string, string>();
    const views = {
      of: (tab: string) => savedViews.get(tab),
      keep: (tab: string, view: string) => {
        savedViews.set(tab, view);
      },
      onRelease: () => () => undefined,
    };

    const store = createTerminalStore(() => undefined, views);
    store.getState().receive({ type: 'show', tab: '1' });
    store.getState().openFind('1', 'needle');
    store
      .getState()
      .findFor('1', 'needle', { ...plainSearch, caseSensitive: true });
    store.getState().keepTabs();
    const released = store.getState().releaseTab('1');
    assert.ok(released !== undefined);
    store.getState().receive({ type: 'hide' });
    assert.strictEqual(store.getState().finds.has('1'), false);

    savedViews.set('1', released);
    const restored = createTerminalStore(() => undefined, views);
    restored.getState().receive({ type: 'show', tab: '1' });
    assert.deepStrictEqual(restored.getState().finds.get('1'), {
      query: 'needle',
      options: { ...plainSearch, caseSensitive: true },
      found: { current: 0, matches: 0 },
      asked: 0,
    });

    restored.getState().receive({ type: 'closed', tab: '1' });
    assert.strictEqual(restored.getState().finds.has('1'), false);
  });
});
