import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { maxCommitSearchQuery } from '../../../../../tools/git/shared/protocol';
import { useCommitFilter } from '../../../../../tools/git/page/commitFiltering';
import { createGitStore, GitStore } from '../../../../../tools/git/page/store';
import { renderIn } from '../../../../helpers/componentFixtures';
import { commitInfo } from '../../../../helpers/gitValues';
import { shown } from './storeFixtures';

suite('Commit filtering hook', () => {
  test('treats oversized queries as empty without posting IPC and stays settled if a stale commitSearch reply arrives', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    vi.useFakeTimers();
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main);
      const posted: unknown[] = [];
      const store = createGitStore((message) => posted.push(message));
      store.getState().receive(shown());

      let latest:
        | {
            readonly searching: boolean;
            readonly found: readonly { readonly hash: string }[] | undefined;
          }
        | undefined;

      function Probe() {
        const result = useCommitFilter(0);
        latest = { searching: result.searching, found: result.found };
        return null;
      }

      const root = createRoot(main);
      await act(async () => {
        renderIn(
          root,
          <GitStore value={store}>
            <Probe />
          </GitStore>,
        );
      });

      await act(async () => {
        store.getState().filterCommits('fix');
      });
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      assert.strictEqual(
        posted.some(
          (message) =>
            typeof message === 'object' &&
            message !== null &&
            Reflect.get(message, 'type') === 'searchCommits' &&
            Reflect.get(message, 'query') === 'fix',
        ),
        true,
      );
      posted.length = 0;

      const oversized = 'q'.repeat(maxCommitSearchQuery + 1);
      await act(async () => {
        store.getState().filterCommits(oversized);
      });
      await act(async () => {
        vi.advanceTimersByTime(300);
      });
      assert.strictEqual(latest?.searching, false);
      assert.deepStrictEqual(latest?.found, []);
      assert.strictEqual(
        posted.some(
          (message) =>
            typeof message === 'object' &&
            message !== null &&
            Reflect.get(message, 'type') === 'searchCommits',
        ),
        false,
      );

      await act(async () => {
        store.getState().receive({
          type: 'commitSearch',
          query: 'fix',
          options: plainSearch,
          limit: 1000,
          result: { commits: [commitInfo('aaaa')], capped: false },
        });
      });
      assert.strictEqual(latest?.searching, false);
      assert.deepStrictEqual(latest?.found, []);

      await act(async () => root.unmount());
    } finally {
      vi.useRealTimers();
      Object.assign(globalThis, saved);
    }
  });
});
