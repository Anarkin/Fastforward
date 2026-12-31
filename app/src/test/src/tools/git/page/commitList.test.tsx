import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import { act } from 'react';
import { JSDOM } from 'jsdom';
import { type ScrollTarget } from '../../../../../tools/git/shared/protocol';
import { CommitHistory } from '../../../../../tools/git/page/commitHistory';
import { createGitStore, GitStore } from '../../../../../tools/git/page/store';
import { commitRowHeight } from '../../../../../tools/git/page/commitListRows';
import { loaded, unchangingMedia } from './commitListFixtures';
import { Commits } from '../../../../../tools/git/page/commitList';
import { renderIn } from '../../../../helpers/componentFixtures';
import { commitInfo } from '../../../../helpers/gitValues';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import { filterLimit } from '../../../../../tools/git/page/commitFilter';

const longHistory = (prefix: string) =>
  loaded(...Array.from({ length: 1000 }, (_, index) => `${prefix}${index}`));

interface ToldPlace {
  readonly hash: string;
  readonly offset: number;
  readonly report: number;
}

const placeIn = (history: CommitHistory, place: ToldPlace | undefined) =>
  place && {
    index: history.positionOf(place.hash) ?? 0,
    offset: place.offset,
    report: place.report,
  };

const laidOutSize = (element: Element) =>
  element.classList.contains('list')
    ? 500
    : element.classList.contains('virtual-row')
      ? commitRowHeight
      : 0;

const laidOutContent = (element: Element) =>
  Math.max(
    laidOutSize(element),
    parseFloat(
      element.querySelector<HTMLElement>(':scope > .virtual-spacer')?.style
        .height ?? '',
    ) || 0,
  );

const listSettled = () => act(() => vi.advanceTimersByTimeAsync(200));

async function scrollingList(
  check: (list: {
    readonly show: (
      worktree: string,
      history: CommitHistory | undefined,
      scrollTarget?: ScrollTarget,
      headCommit?: string,
    ) => Promise<void>;
    readonly scroll: (top: number) => Promise<void>;
    readonly filter: (found: readonly string[]) => Promise<void>;
    readonly select: (hash: string) => Promise<void>;
    readonly selected: () => string | undefined;
    readonly step: (direction: 'previous' | 'next') => Promise<void>;
    readonly top: () => number;
    readonly told: () => ToldPlace | undefined;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  const { window } = dom;
  window.matchMedia = unchangingMedia(window);
  const tops = new WeakMap<Element, number>();
  const scrollTo = (element: Element, top: number) => {
    const next = Math.max(
      0,
      Math.min(top, laidOutContent(element) - laidOutSize(element)),
    );
    if ((tops.get(element) ?? 0) !== next) {
      tops.set(element, next);
      window.setTimeout(() =>
        element.dispatchEvent(new window.Event('scroll')),
      );
    }
    return next;
  };
  Object.defineProperties(window.HTMLElement.prototype, {
    offsetWidth: { get: () => 300 },
    offsetHeight: {
      get(this: HTMLElement) {
        return laidOutSize(this);
      },
    },
    getBoundingClientRect: {
      value(this: HTMLElement) {
        return new window.DOMRect(0, 0, 300, laidOutSize(this));
      },
    },
    clientHeight: {
      get(this: HTMLElement) {
        return laidOutSize(this);
      },
    },
    scrollHeight: {
      get(this: HTMLElement) {
        return laidOutContent(this);
      },
    },
    scrollTop: {
      get(this: HTMLElement) {
        return scrollTo(this, tops.get(this) ?? 0);
      },
      set(this: HTMLElement, top: number) {
        scrollTo(this, top);
      },
    },
    scrollTo: {
      value(this: HTMLElement, { top }: ScrollToOptions) {
        scrollTo(this, top ?? 0);
      },
    },
  });
  const globals = {
    window,
    document: window.document,
    Element: window.Element,
    HTMLElement: window.HTMLElement,
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  const { createRoot } = await import('react-dom/client');
  vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
  try {
    const main = window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    const told: ToldPlace[] = [];
    const store = createGitStore((message) => {
      if (message.type === 'scrolled') {
        told.push({
          hash: message.hash,
          offset: message.offset,
          report: message.report,
        });
      }
    });
    const list = () => {
      const found = main.querySelector('.list');
      assert.ok(found);
      return found;
    };
    await check({
      show: async (worktree, history, scrollTarget, headCommit) => {
        await act(async () => {
          store.setState({
            tab: {
              ...store.getState().tab,
              root: worktree,
              history,
              scrollTarget,
              ...(headCommit !== undefined && {
                repository: { head: 'main', headCommit, refs: [], stashes: [] },
              }),
            },
          });
          renderIn(
            root,
            <GitStore value={store}>
              <Commits />
            </GitStore>,
          );
        });
        await listSettled();
      },
      scroll: async (top) => {
        list().scrollTop = top;
        await listSettled();
        await act(async () => {
          list().dispatchEvent(new window.Event('scroll'));
        });
        await listSettled();
      },
      filter: async (found) => {
        await act(async () => {
          const { tab } = store.getState();
          assert.ok(tab.root !== undefined);
          store.setState({
            worktreeStates: new Map([
              [
                tab.root,
                { commitFilter: { query: 'xyz', options: plainSearch } },
              ],
            ]),
            tab: {
              ...tab,
              commitSearch: {
                type: 'commitSearch',
                query: 'xyz',
                options: plainSearch,
                limit: filterLimit,
                result: {
                  commits: found.map((hash) => commitInfo(hash)),
                  capped: false,
                },
              },
            },
          });
        });
        await listSettled();
      },
      select: async (hash) => {
        await act(async () => {
          store.setState({ tab: { ...store.getState().tab, hash } });
        });
      },
      selected: () => store.getState().tab.hash,
      step: async (direction) => {
        const buttons = main.querySelectorAll<HTMLButtonElement>(
          '.search-steps button',
        );
        const button = direction === 'previous' ? buttons[0] : buttons[1];
        assert.ok(button);
        await act(async () => {
          button.click();
        });
        await listSettled();
      },
      top: () => list().scrollTop,
      told: () => told.at(-1),
    });
    await act(async () => {
      root.unmount();
    });
  } finally {
    vi.useRealTimers();
    Object.assign(globalThis, saved);
  }
}

suite('Commit list places', () => {
  test('opens the history of another worktree where it was left, or at its top, also when it is drawn straight after the history it replaces, as the page may take both at once while busy', async () => {
    await scrollingList(async ({ show, scroll, top, told }) => {
      await show('a', longHistory('a'));
      await scroll(278 * commitRowHeight);
      const leftA = told();
      await show('b', undefined);
      await show('b', longHistory('b'));
      assert.strictEqual(top(), 0);
      await scroll(56 * commitRowHeight);
      const leftB = told();
      const backToA = longHistory('a');
      await show('a', backToA, placeIn(backToA, leftA));
      assert.strictEqual(top(), 278 * commitRowHeight);
      const backToB = longHistory('b');
      await show('b', backToB, placeIn(backToB, leftB));
      assert.strictEqual(top(), 56 * commitRowHeight);
      await show('c', longHistory('c'));
      assert.strictEqual(top(), 0);
    });
  });

  test('scrolls a filtered list on its own, neither to where the main process says the whole history is scrolled nor telling it its rows as places of the whole history, as a filtered list came back at its end', async () => {
    await scrollingList(async ({ show, scroll, filter, top, told }) => {
      const history = longHistory('a');
      await show('a', history);
      await scroll(278 * commitRowHeight);
      const whole = told();
      await filter(Array.from({ length: 300 }, (_, index) => `a${index * 3}`));
      await scroll(20 * commitRowHeight);
      assert.deepStrictEqual(told(), whole);
      await show('a', history, { index: 900 });
      assert.strictEqual(top(), 20 * commitRowHeight);
      assert.deepStrictEqual(told(), whole);
    });
  });

  test('keeps a single matching filtered commit selected when stepping to next or previous match', async () => {
    await scrollingList(async ({ show, filter, select, selected, step }) => {
      await show('a', longHistory('a'));
      await filter(['a5']);
      await select('a5');
      await step('next');
      assert.strictEqual(selected(), 'a5');
      await step('previous');
      assert.strictEqual(selected(), 'a5');
    });
  });

  test('scrolls the commit list to reveal an off-screen match when stepping through filtered commits', async () => {
    await scrollingList(
      async ({ show, filter, select, selected, step, top }) => {
        await show('a', longHistory('a'));
        await filter(Array.from({ length: 100 }, (_, index) => `a${index}`));
        await select('a0');
        assert.strictEqual(top(), 0);
        await step('previous');
        assert.strictEqual(selected(), 'a99');
        assert.ok(top() > 0);
      },
    );
  });
});
