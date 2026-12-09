import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { describe, test } from 'vitest';
import { PromptPopup } from '../../../../../lib/page/promptPopup';
import { strings } from '../../../../../lib/shared/strings';
import { CreateBranchPopup } from '../../../../../tools/git/page/createBranchPopup';
import { CreateTagPopup } from '../../../../../tools/git/page/createTagPopup';
import { orphanedRefFailure } from '../../../../../tools/git/page/refSlice';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import { createGitStore, GitStore } from '../../../../../tools/git/page/store';
import type {
  GitToHost,
  InProgressKind,
  RefInfo,
} from '../../../../../tools/git/shared/protocol';
import { renameBranchProblem } from '../../../../../tools/git/shared/refValidation';

const hash = 'abcdef1234567890abcdef1234567890abcdef12';

async function withDom(
  run: (dom: JSDOM, main: HTMLElement) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>');
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    HTMLInputElement: dom.window.HTMLInputElement,
    HTMLTextAreaElement: dom.window.HTMLTextAreaElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  try {
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    await run(dom, main);
  } finally {
    Object.assign(globalThis, saved);
  }
}

function setFieldValue(
  dom: JSDOM,
  element: HTMLInputElement | HTMLTextAreaElement,
  value: string,
): void {
  const prototype =
    element instanceof dom.window.HTMLTextAreaElement
      ? dom.window.HTMLTextAreaElement.prototype
      : dom.window.HTMLInputElement.prototype;
  Reflect.set(prototype, 'value', value, element);
  element.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}

function makeStore(
  posted: GitToHost[],
  refs: readonly RefInfo[],
  inProgress?: InProgressKind,
) {
  return createGitStore((message) => posted.push(message), {
    tab: {
      ...emptyTabView,
      root: '/repo',
      repository: {
        head: 'main',
        headCommit: hash,
        refs,
        ...(inProgress !== undefined && { inProgress }),
        stashes: [],
      },
    },
  });
}

describe('Ref popups', () => {
  test('CreateBranchPopup defaults Check out on, validates live, disables Check out during rebase, and handles refResult errors', async () => {
    await withDom(async (dom, main) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(main);
      const posted: GitToHost[] = [];
      const store = makeStore(posted, [
        { kind: 'branch', name: 'main', commit: hash },
      ]);
      store.getState().openCreateBranch(hash, 'origin/main');
      const modal = store.getState().refModal;
      assert.ok(modal?.kind === 'createBranch');

      await act(async () => {
        root.render(
          <GitStore value={store}>
            <CreateBranchPopup modal={modal} platform="win32" />
          </GitStore>,
        );
      });

      const input = main.querySelector<HTMLInputElement>('input.prompt-input');
      const checkbox = main.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      const submit = main.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      assert.ok(input && checkbox && submit);
      assert.strictEqual(checkbox.checked, true);
      assert.strictEqual(checkbox.disabled, false);
      assert.strictEqual(submit.disabled, true);
      assert.strictEqual(main.querySelector('[role="alert"]'), null);

      await act(async () => setFieldValue(dom, input, 'Main'));
      assert.strictEqual(submit.disabled, true);
      assert.match(
        main.querySelector('[role="alert"]')?.textContent ?? '',
        /differs only by case/,
      );

      await act(async () => setFieldValue(dom, input, 'feature/a'));
      assert.strictEqual(submit.disabled, false);
      assert.strictEqual(main.querySelector('[role="alert"]'), null);

      await act(async () => {
        main
          .querySelector('form')
          ?.dispatchEvent(
            new dom.window.Event('submit', { bubbles: true, cancelable: true }),
          );
      });
      assert.deepStrictEqual(posted, [
        {
          type: 'createBranch',
          root: '/repo',
          name: 'feature/a',
          commit: hash,
          checkout: true,
          request: 1,
        },
      ]);
      assert.strictEqual(store.getState().refBusy, true);

      await act(async () => {
        store.getState().receive({
          type: 'refResult',
          root: '/repo',
          request: 1,
          ok: false,
          error: 'Working tree has uncommitted changes.',
        });
      });
      assert.strictEqual(store.getState().refBusy, false);
      assert.ok(store.getState().refModal !== undefined);
      assert.strictEqual(dom.window.document.activeElement, input);
      assert.strictEqual(
        main.querySelector('[role="alert"]')?.textContent,
        'Working tree has uncommitted changes.',
      );

      await act(async () => {
        checkbox.click();
      });
      assert.strictEqual(checkbox.checked, false);
      assert.strictEqual(main.querySelector('[role="alert"]'), null);

      await act(async () => {
        main
          .querySelector('form')
          ?.dispatchEvent(
            new dom.window.Event('submit', { bubbles: true, cancelable: true }),
          );
      });
      await act(async () => {
        store.getState().receive({
          type: 'refResult',
          root: '/repo',
          request: 2,
          ok: true,
        });
      });
      assert.strictEqual(store.getState().refModal, undefined);

      const rebasingStore = makeStore(
        posted,
        [{ kind: 'branch', name: 'main', commit: hash }],
        'rebase',
      );
      rebasingStore.getState().openCreateBranch(hash);
      const rebasingModal = rebasingStore.getState().refModal;
      assert.ok(rebasingModal?.kind === 'createBranch');
      await act(async () => {
        root.render(
          <GitStore value={rebasingStore}>
            <CreateBranchPopup
              key="rebasing"
              modal={rebasingModal}
              platform="linux"
            />
          </GitStore>,
        );
      });
      const disabledCheck = main.querySelector<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      const checkLabel = main.querySelector<HTMLLabelElement>('.ref-option');
      assert.ok(disabledCheck && checkLabel);
      assert.strictEqual(disabledCheck.checked, false);
      assert.strictEqual(disabledCheck.disabled, true);
      assert.strictEqual(
        checkLabel.dataset.tip,
        strings.refForm.checkoutBlockedByOperation('rebase'),
      );

      await act(async () => {
        rebasingStore.getState().receive({
          type: 'repository',
          head: 'main',
          headCommit: hash,
          refs: [{ kind: 'branch', name: 'main', commit: hash }],
          stashes: [],
        });
      });
      assert.strictEqual(disabledCheck.disabled, false);
      assert.strictEqual(disabledCheck.checked, true);

      await act(async () => root.unmount());
    });
  });

  test('CreateTagPopup submits lightweight and annotated tags and blocks duplicate tags', async () => {
    await withDom(async (dom, main) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(main);
      const posted: GitToHost[] = [];
      const store = makeStore(posted, [
        { kind: 'tag', name: 'v1.0', commit: hash },
      ]);
      store.getState().openCreateTag(hash, 'main');
      const modal = store.getState().refModal;
      assert.ok(modal?.kind === 'createTag');

      await act(async () => {
        root.render(
          <GitStore value={store}>
            <CreateTagPopup modal={modal} platform="linux" />
          </GitStore>,
        );
      });

      const input = main.querySelector<HTMLInputElement>('input.prompt-input');
      const textarea = main.querySelector<HTMLTextAreaElement>(
        'textarea.tag-message',
      );
      const submit = main.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      assert.ok(input && textarea && submit);
      const messageField = main.querySelector('.ref-field');
      assert.ok(messageField?.contains(textarea));
      assert.strictEqual(messageField?.querySelector('label')?.className, '');

      await act(async () => setFieldValue(dom, input, 'v1.0'));
      assert.strictEqual(submit.disabled, true);
      assert.match(
        main.querySelector('[role="alert"]')?.textContent ?? '',
        /already exists/,
      );

      await act(async () => setFieldValue(dom, input, 'v1.1'));
      assert.strictEqual(submit.disabled, false);
      await act(async () => {
        main
          .querySelector('form')
          ?.dispatchEvent(
            new dom.window.Event('submit', { bubbles: true, cancelable: true }),
          );
      });
      assert.deepStrictEqual(posted.at(-1), {
        type: 'createTag',
        root: '/repo',
        name: 'v1.1',
        commit: hash,
        request: 1,
      });

      await act(async () => {
        store.getState().receive({
          type: 'refResult',
          root: '/repo',
          request: 1,
          ok: false,
          error: 'retry',
        });
      });
      assert.strictEqual(dom.window.document.activeElement, input);
      await act(async () =>
        setFieldValue(dom, textarea, 'Release 1.1\n\nNotes'),
      );
      await act(async () => {
        textarea.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', {
            key: 'Enter',
            ctrlKey: true,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.deepStrictEqual(posted.at(-1), {
        type: 'createTag',
        root: '/repo',
        name: 'v1.1',
        commit: hash,
        message: 'Release 1.1\n\nNotes',
        request: 2,
      });

      await act(async () => root.unmount());
    });
  });

  test('PromptPopup with canConfirm disables submit while unchanged without showing an alert and opens force delete prompt on server request', async () => {
    await withDom(async (dom, main) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(main);
      const confirmed: string[] = [];
      let typed: { readonly value: string } | undefined;
      const renderPrompt = async () => {
        await act(async () => {
          root.render(
            <PromptPopup
              title={strings.refForm.renameBranchTitle}
              lines={strings.refForm.branchLines('Fix')}
              label={strings.refForm.newName}
              confirm={strings.refForm.rename}
              initial="Fix"
              selectedUpTo={3}
              problemOf={(to) =>
                renameBranchProblem(to, 'Fix', ['Fix', 'main'], true)
              }
              canConfirm={(to) => to !== 'Fix'}
              typed={typed}
              onTyped={(next) => {
                typed = next;
              }}
              onConfirm={(to) => confirmed.push(to)}
              onCancel={() => undefined}
            />,
          );
        });
      };

      await renderPrompt();
      const submit = main.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      const input = main.querySelector<HTMLInputElement>('input.prompt-input');
      assert.ok(submit && input);
      assert.strictEqual(submit.disabled, true);
      assert.strictEqual(main.querySelector('[role="alert"]'), null);

      await act(async () => setFieldValue(dom, input, 'fix'));
      await renderPrompt();
      const updatedSubmit = main.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      assert.ok(updatedSubmit);
      assert.strictEqual(updatedSubmit.disabled, false);
      await act(async () => {
        main
          .querySelector('form')
          ?.dispatchEvent(
            new dom.window.Event('submit', { bubbles: true, cancelable: true }),
          );
      });
      assert.deepStrictEqual(confirmed, ['fix']);

      const posted: GitToHost[] = [];
      const store = makeStore(posted, []);
      store.getState().receive({
        type: 'confirmForceDeleteBranch',
        root: '/repo',
        name: 'unmerged',
      });
      assert.deepStrictEqual(store.getState().refAsk, {
        kind: 'forceDeleteBranch',
        name: 'unmerged',
      });
      store.getState().answerRef(true);
      assert.deepStrictEqual(posted, [
        { type: 'deleteBranch', root: '/repo', name: 'unmerged', force: true },
      ]);

      await act(async () => root.unmount());
    });
  });

  test('ignores stale refResult responses for dismissed or superseded modals and surfaces orphaned failures', () => {
    const posted: GitToHost[] = [];
    const store = makeStore(posted, [
      { kind: 'branch', name: 'main', commit: hash },
    ]);
    store.getState().openCreateBranch(hash);
    store.getState().createBranch('first', hash, true);
    assert.strictEqual(store.getState().refRequest, 1);

    store.getState().closeRefModal();
    const orphanedFail = {
      type: 'refResult',
      root: '/repo',
      request: 1,
      ok: false,
      error: 'Hook failed',
    } as const;
    assert.strictEqual(
      orphanedRefFailure(store.getState(), orphanedFail),
      'Hook failed',
    );
    store.getState().receive(orphanedFail);
    assert.strictEqual(store.getState().refModal, undefined);
    assert.strictEqual(store.getState().refError, undefined);

    store.getState().openRenameBranch('main');
    const staleSuccess = {
      type: 'refResult',
      root: '/repo',
      request: 1,
      ok: true,
    } as const;
    assert.strictEqual(
      orphanedRefFailure(store.getState(), staleSuccess),
      undefined,
    );
    store.getState().receive(staleSuccess);
    assert.deepStrictEqual(store.getState().refModal, {
      kind: 'renameBranch',
      name: 'main',
    });

    store.getState().openCreateTag(hash);
    store.getState().createTag('v2', hash);
    assert.strictEqual(store.getState().refRequest, 2);
    assert.strictEqual(
      orphanedRefFailure(store.getState(), orphanedFail),
      'Hook failed',
    );
    store.getState().receive(orphanedFail);
    assert.strictEqual(store.getState().refBusy, true);
    assert.strictEqual(store.getState().refError, undefined);
    assert.deepStrictEqual(store.getState().refModal, {
      kind: 'createTag',
      commit: hash,
      fromRef: undefined,
    });
  });
});
