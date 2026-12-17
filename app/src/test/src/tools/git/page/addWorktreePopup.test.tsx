import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { describe, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { AddWorktreePopup } from '../../../../../tools/git/page/addWorktreePopup';
import type { AddWorktreeSource } from '../../../../../tools/git/page/refAsk';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import { createGitStore, GitStore } from '../../../../../tools/git/page/store';
import type {
  GitToHost,
  RefInfo,
} from '../../../../../tools/git/shared/protocol';

const hash = 'abcdef1234567890abcdef1234567890abcdef12';

async function withDom(
  run: (
    dom: JSDOM,
    main: HTMLElement,
    createRoot: (typeof import('react-dom/client'))['createRoot'],
  ) => void,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>');
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  try {
    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    run(dom, main, createRoot);
  } finally {
    Object.assign(globalThis, saved);
    dom.window.close();
  }
}

function setInput(dom: JSDOM, input: HTMLInputElement, value: string): void {
  Reflect.set(dom.window.HTMLInputElement.prototype, 'value', value, input);
  input.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}

function makeStore(posted: GitToHost[], refs: readonly RefInfo[]) {
  return createGitStore((message) => posted.push(message), {
    tab: {
      ...emptyTabView,
      root: '/code/myapp',
      repository: {
        head: 'main',
        headCommit: hash,
        refs,
        stashes: [],
      },
    },
    worktrees: [
      {
        root: '/code/myapp',
        name: 'main',
        folder: 'myapp',
        main: true,
        missing: false,
      },
    ],
  });
}

describe('AddWorktreePopup', () => {
  test('defaults to Existing branch for an unused local branch and submits existing mode', async () => {
    const posted: GitToHost[] = [];
    const store = makeStore(posted, [
      { kind: 'branch', name: 'main', commit: hash },
      { kind: 'branch', name: 'topic', commit: hash },
    ]);
    const source: AddWorktreeSource = {
      commit: hash,
      fromRef: 'topic',
      refKind: 'branch',
      branchInUse: false,
    };
    await withDom((dom, main, createRoot) => {
      const root = createRoot(main);
      act(() => {
        root.render(
          <GitStore value={store}>
            <AddWorktreePopup
              modal={{ kind: 'addWorktree', ...source }}
              platform="linux"
            />
          </GitStore>,
        );
      });
      const form = main.querySelector('form');
      assert.ok(form);
      const submit = main.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      assert.strictEqual(submit?.disabled, false);
      act(() => {
        form.dispatchEvent(
          new dom.window.Event('submit', { bubbles: true, cancelable: true }),
        );
      });
      assert.deepStrictEqual(posted.at(-1), {
        type: 'addWorktree',
        root: '/code/myapp',
        folder: '/code',
        name: 'myapp-topic',
        mode: 'existing',
        commit: hash,
        branch: 'topic',
        switchTo: true,
        request: 1,
      });
      act(() => root.unmount());
    });
  });

  test('disables Existing branch when in use and tracks remote branches in New branch mode', async () => {
    const posted: GitToHost[] = [];
    const store = makeStore(posted, [
      { kind: 'branch', name: 'main', commit: hash },
      { kind: 'remote', name: 'origin/pr-42', commit: hash, remote: 'origin' },
    ]);
    await withDom((dom, main, createRoot) => {
      const root = createRoot(main);
      act(() => {
        root.render(
          <GitStore value={store}>
            <AddWorktreePopup
              modal={{
                kind: 'addWorktree',
                commit: hash,
                fromRef: 'main',
                refKind: 'branch',
                branchInUse: true,
              }}
              platform="linux"
            />
          </GitStore>,
        );
      });
      const radios = main.querySelectorAll<HTMLInputElement>(
        'input[type="radio"]',
      );
      assert.strictEqual(radios[0]?.disabled, true);
      assert.strictEqual(radios[1]?.checked, true);

      act(() => {
        root.render(
          <GitStore value={store}>
            <AddWorktreePopup
              key="remote"
              modal={{
                kind: 'addWorktree',
                commit: hash,
                fromRef: 'origin/pr-42',
                refKind: 'remote',
                remote: 'origin',
              }}
              platform="linux"
            />
          </GitStore>,
        );
      });
      const form = main.querySelector('form');
      assert.ok(form);
      act(() => {
        form.dispatchEvent(
          new dom.window.Event('submit', { bubbles: true, cancelable: true }),
        );
      });
      assert.deepStrictEqual(posted.at(-1), {
        type: 'addWorktree',
        root: '/code/myapp',
        folder: '/code',
        name: 'myapp-pr-42',
        mode: 'new',
        commit: hash,
        branch: 'pr-42',
        trackRemote: 'origin/pr-42',
        switchTo: true,
        request: 1,
      });

      act(() => {
        store.getState().receive({
          type: 'refResult',
          root: '/code/myapp',
          request: 1,
          ok: false,
          error: 'Taken',
        });
      });
      const branchInput = main.querySelector<HTMLInputElement>(
        `input[placeholder="${strings.worktree.branchPlaceholder}"]`,
      );
      assert.ok(branchInput);
      act(() => {
        setInput(dom, branchInput, 'main');
      });
      assert.match(
        main.querySelector('[role="alert"]')?.textContent ?? '',
        /already exists/,
      );
      act(() => root.unmount());
    });
  });

  test('supports Detached HEAD mode and updates folder on worktreeFolder message', async () => {
    const posted: GitToHost[] = [];
    const store = makeStore(posted, [
      { kind: 'branch', name: 'main', commit: hash },
    ]);
    await withDom((dom, main, createRoot) => {
      const root = createRoot(main);
      act(() => {
        root.render(
          <GitStore value={store}>
            <AddWorktreePopup
              modal={{ kind: 'addWorktree', commit: hash }}
              platform="linux"
            />
          </GitStore>,
        );
      });
      const radios = main.querySelectorAll<HTMLInputElement>(
        'input[type="radio"]',
      );
      act(() => {
        radios[1]?.click();
      });
      act(() => {
        store
          .getState()
          .receive({ type: 'worktreeFolder', folder: '/other/base' });
      });
      const checkbox = main.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      act(() => {
        checkbox?.click();
      });
      const form = main.querySelector('form');
      assert.ok(form);
      act(() => {
        form.dispatchEvent(
          new dom.window.Event('submit', { bubbles: true, cancelable: true }),
        );
      });
      assert.deepStrictEqual(posted.at(-1), {
        type: 'addWorktree',
        root: '/code/myapp',
        folder: '/other/base',
        name: `myapp-${hash.slice(0, 7)}`,
        mode: 'detach',
        commit: hash,
        switchTo: false,
        request: 1,
      });

      act(() => {
        store.getState().receive({
          type: 'refResult',
          root: '/code/myapp',
          request: 1,
          ok: false,
        });
      });

      const browse = Array.from(main.querySelectorAll('button')).find(
        (button) => button.textContent === strings.tabs.browse,
      );
      assert.ok(browse);
      act(() => {
        browse.click();
      });
      assert.deepStrictEqual(posted.at(-1), {
        type: 'chooseWorktreeFolder',
        root: '/code/myapp',
        folder: '/other/base',
      });

      const nameInput = main.querySelector<HTMLInputElement>(
        `input[placeholder="myapp-${hash.slice(0, 7)}"]`,
      );
      assert.ok(nameInput);
      act(() => {
        setInput(dom, nameInput, 'custom-dir');
      });
      assert.strictEqual(
        main.querySelector('.clone-target')?.textContent,
        '/other/base/custom-dir',
      );

      act(() => {
        store.getState().receive({
          type: 'worktreeTarget',
          folder: '/other/base',
          name: 'custom-dir',
          problem: 'Folder already taken',
        });
      });
      assert.strictEqual(
        main.querySelector('[role="alert"]')?.textContent,
        'Folder already taken',
      );
      const submit = main.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      assert.strictEqual(submit?.disabled, true);
      act(() => root.unmount());
    });
  });

  test('restores focus inside the dialog when addWorktree fails after controls were disabled', async () => {
    const posted: GitToHost[] = [];
    const store = makeStore(posted, [
      { kind: 'branch', name: 'main', commit: hash },
    ]);
    await withDom((dom, main, createRoot) => {
      const root = createRoot(main);
      act(() => {
        root.render(
          <GitStore value={store}>
            <AddWorktreePopup
              modal={{ kind: 'addWorktree', commit: hash }}
              platform="linux"
            />
          </GitStore>,
        );
      });
      const branchInput = main.querySelector<HTMLInputElement>(
        `input[placeholder="${strings.worktree.branchPlaceholder}"]`,
      );
      const form = main.querySelector('form');
      assert.ok(branchInput && form);
      act(() => {
        setInput(dom, branchInput, 'feat-wt');
      });
      act(() => {
        form.dispatchEvent(
          new dom.window.Event('submit', { bubbles: true, cancelable: true }),
        );
      });
      branchInput.blur();
      assert.notStrictEqual(dom.window.document.activeElement, branchInput);
      act(() => {
        store.getState().receive({
          type: 'refResult',
          root: '/code/myapp',
          request: 1,
          ok: false,
          error: 'Path already exists',
        });
      });
      assert.strictEqual(dom.window.document.activeElement, branchInput);
      act(() => root.unmount());
    });
  });
});
