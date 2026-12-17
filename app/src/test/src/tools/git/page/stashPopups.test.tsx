import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, isValidElement } from 'react';
import { describe, test } from 'vitest';
import { ConfirmPopup } from '../../../../../lib/page/confirmPopup';
import { strings } from '../../../../../lib/shared/strings';
import { Files } from '../../../../../tools/git/page/filesColumn';
import { refConfirmContent } from '../../../../../tools/git/page/refAsk';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import { StashBranchPopup } from '../../../../../tools/git/page/stashBranchPopup';
import { StashPopup } from '../../../../../tools/git/page/stashPopup';
import { createGitStore, GitStore } from '../../../../../tools/git/page/store';
import {
  workingTreeHash,
  type FileChange,
  type GitToHost,
  type InProgressKind,
  type RefInfo,
} from '../../../../../tools/git/shared/protocol';
import { renderedBy } from '../../../../helpers/componentFixtures';
import { fileChange } from '../../../../helpers/gitValues';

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

function setInputValue(
  dom: JSDOM,
  element: HTMLInputElement,
  value: string,
): void {
  Reflect.set(dom.window.HTMLInputElement.prototype, 'value', value, element);
  element.dispatchEvent(new dom.window.Event('input', { bubbles: true }));
}

function makeStore(
  posted: GitToHost[],
  options: {
    readonly hash?: string | undefined;
    readonly operating?: boolean;
    readonly files?: readonly FileChange[];
    readonly staged?: readonly FileChange[];
    readonly refs?: readonly RefInfo[];
    readonly head?: string | undefined;
    readonly headCommit?: string | undefined;
    readonly inProgress?: InProgressKind;
  } = {},
) {
  return createGitStore((message) => posted.push(message), {
    tab: {
      ...emptyTabView,
      root: '/repo',
      hash: options.hash,
      operating: options.operating ?? false,
      files: options.files ?? [],
      staged: options.staged ?? [],
      repository: {
        head: 'head' in options ? options.head : 'main',
        headCommit: 'headCommit' in options ? options.headCommit : hash,
        refs: options.refs ?? [{ kind: 'branch', name: 'main', commit: hash }],
        ...(options.inProgress !== undefined && {
          inProgress: options.inProgress,
        }),
        stashes: [],
      },
    },
  });
}

function stashButtonOf(
  options: Parameters<typeof makeStore>[1],
  operating = false,
) {
  const store = makeStore([], {
    ...options,
    hash: workingTreeHash,
    operating,
  });
  const column = renderedBy(Files, {}, { git: store });
  assert.ok(
    isValidElement<{
      start?: React.ReactElement<{
        children: React.ReactElement<{
          disabled?: boolean;
          'data-tip'?: string;
        }>[];
      }>;
    }>(column),
  );
  const button = column.props.start?.props.children[1];
  assert.ok(button);
  return button.props;
}

describe('Stash popups and carry-checkout confirm', () => {
  test('StashPopup defaults Include untracked on, manages mode/option states, validates empty matching sets, and restores focus on error', async () => {
    await withDom(async (dom, main) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(main);
      const posted: GitToHost[] = [];
      const store = makeStore(posted, {
        files: [fileChange('untracked.txt', { status: 'U' })],
        staged: [],
      });
      store.getState().openCreateStash();

      await act(async () => {
        root.render(
          <GitStore value={store}>
            <StashPopup />
          </GitStore>,
        );
      });

      const messageInput =
        main.querySelector<HTMLInputElement>('input.prompt-input');
      const radios = main.querySelectorAll<HTMLInputElement>(
        'input[type="radio"]',
      );
      const checkboxes = main.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      const submit = main.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      assert.ok(messageInput && submit);
      assert.strictEqual(radios.length, 2);
      assert.strictEqual(checkboxes.length, 2);
      const [allRadio, stagedRadio] = radios;
      const [untrackedCheck, keepCheck] = checkboxes;
      assert.ok(allRadio && stagedRadio && untrackedCheck && keepCheck);

      assert.strictEqual(dom.window.document.activeElement, messageInput);
      assert.strictEqual(allRadio.checked, true);
      assert.strictEqual(stagedRadio.disabled, true);
      assert.strictEqual(untrackedCheck.checked, true);
      assert.strictEqual(keepCheck.checked, false);
      assert.strictEqual(keepCheck.disabled, true);
      assert.strictEqual(submit.disabled, false);
      assert.strictEqual(
        messageInput.getAttribute('aria-label'),
        strings.stash.message,
      );
      assert.ok(messageInput.classList.contains('stash-message'));
      assert.strictEqual(main.querySelector('label[for$="message"]'), null);

      await act(async () => untrackedCheck.click());
      assert.strictEqual(untrackedCheck.checked, false);
      assert.strictEqual(submit.disabled, true);
      assert.strictEqual(
        main.querySelector('[role="alert"]')?.textContent,
        strings.stash.nothingToStash,
      );

      await act(async () => untrackedCheck.click());
      assert.strictEqual(submit.disabled, false);
      assert.strictEqual(main.querySelector('[role="alert"]'), null);

      await act(async () => setInputValue(dom, messageInput, '  wip note  '));
      await act(async () => {
        main
          .querySelector('form')
          ?.dispatchEvent(
            new dom.window.Event('submit', { bubbles: true, cancelable: true }),
          );
      });
      assert.deepStrictEqual(posted, [
        {
          type: 'createStash',
          root: '/repo',
          mode: 'all',
          message: 'wip note',
          includeUntracked: true,
          keepIndex: false,
          request: 1,
        },
      ]);

      await act(async () => {
        store.getState().receive({
          type: 'refResult',
          root: '/repo',
          request: 1,
          ok: false,
          error: 'Could not stash.',
        });
      });
      assert.strictEqual(dom.window.document.activeElement, messageInput);
      assert.strictEqual(
        main.querySelector('[role="alert"]')?.textContent,
        'Could not stash.',
      );

      const stagedPosted: GitToHost[] = [];
      const stagedStore = makeStore(stagedPosted, {
        files: [fileChange('a.ts'), fileChange('new.txt', { status: 'U' })],
        staged: [fileChange('a.ts')],
      });
      stagedStore.getState().openCreateStash();
      await act(async () => {
        root.render(
          <GitStore value={stagedStore}>
            <StashPopup key="staged" />
          </GitStore>,
        );
      });
      const stagedRadios = main.querySelectorAll<HTMLInputElement>(
        'input[type="radio"]',
      );
      const stagedChecks = main.querySelectorAll<HTMLInputElement>(
        'input[type="checkbox"]',
      );
      assert.strictEqual(stagedRadios[1]?.disabled, false);
      assert.strictEqual(stagedChecks[1]?.disabled, false);

      await act(async () => stagedRadios[1]?.click());
      assert.strictEqual(stagedRadios[1]?.checked, true);
      assert.strictEqual(stagedChecks[0]?.disabled, true);
      assert.strictEqual(stagedChecks[0]?.checked, false);
      assert.strictEqual(stagedChecks[1]?.disabled, true);

      await act(async () => {
        main
          .querySelector('form')
          ?.dispatchEvent(
            new dom.window.Event('submit', { bubbles: true, cancelable: true }),
          );
      });
      assert.deepStrictEqual(stagedPosted, [
        {
          type: 'createStash',
          root: '/repo',
          mode: 'staged',
          includeUntracked: false,
          keepIndex: false,
          request: 1,
        },
      ]);

      await act(async () => root.unmount());
    });
  });

  test('StashBranchPopup validates live branch names and posts stashBranch', async () => {
    await withDom(async (dom, main) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(main);
      const posted: GitToHost[] = [];
      const store = makeStore(posted, {
        refs: [{ kind: 'branch', name: 'main', commit: hash }],
      });
      store.getState().openStashBranch('stash@{0}', hash);
      const modal = store.getState().refModal;
      assert.ok(modal?.kind === 'stashBranch');

      await act(async () => {
        root.render(
          <GitStore value={store}>
            <StashBranchPopup modal={modal} platform="win32" />
          </GitStore>,
        );
      });

      const input = main.querySelector<HTMLInputElement>('input.prompt-input');
      const submit = main.querySelector<HTMLButtonElement>(
        'button[type="submit"]',
      );
      assert.ok(input && submit);
      assert.strictEqual(dom.window.document.activeElement, input);
      assert.strictEqual(submit.disabled, true);

      await act(async () => setInputValue(dom, input, 'Main'));
      assert.strictEqual(submit.disabled, true);
      assert.match(
        main.querySelector('[role="alert"]')?.textContent ?? '',
        /differs only by case/,
      );

      await act(async () => setInputValue(dom, input, 'from-stash'));
      assert.strictEqual(submit.disabled, false);

      await act(async () => {
        main
          .querySelector('form')
          ?.dispatchEvent(
            new dom.window.Event('submit', { bubbles: true, cancelable: true }),
          );
      });
      assert.deepStrictEqual(posted, [
        {
          type: 'stashBranch',
          root: '/repo',
          name: 'from-stash',
          stashName: 'stash@{0}',
          stashCommit: hash,
          request: 1,
        },
      ]);

      await act(async () => {
        store.getState().receive({
          type: 'refResult',
          root: '/repo',
          request: 1,
          ok: true,
        });
      });
      assert.strictEqual(store.getState().refModal, undefined);

      await act(async () => root.unmount());
    });
  });

  test('confirmDirtyCheckout populates refAsk and routes Stash & Switch vs Stash, Switch & Pop', async () => {
    await withDom(async (_dom, main) => {
      const { createRoot } = await import('react-dom/client');
      const root = createRoot(main);
      const posted: GitToHost[] = [];
      const store = makeStore(posted);

      store.getState().receive({
        type: 'confirmDirtyCheckout',
        root: '/repo',
        target: { kind: 'branch', name: 'feature' },
      });
      const ask = store.getState().refAsk;
      assert.deepStrictEqual(ask, {
        kind: 'dirtyCheckout',
        target: { kind: 'branch', name: 'feature' },
      });
      const confirm = refConfirmContent(ask);
      const { extra } = confirm;
      assert.ok(extra !== undefined);

      await act(async () => {
        root.render(
          <ConfirmPopup
            title={confirm.title}
            message={confirm.message}
            lines={confirm.lines}
            confirm={confirm.confirm}
            extra={{
              label: extra.label,
              onClick: store.getState().answerRefExtra,
            }}
            onConfirm={() => store.getState().answerRef(true)}
            onCancel={() => store.getState().answerRef(false)}
          />,
        );
      });

      const buttons = [
        ...main.querySelectorAll<HTMLButtonElement>('.confirm-button'),
      ];
      assert.deepStrictEqual(
        buttons.map((button) => button.textContent),
        [
          strings.confirm.cancel,
          strings.stashConfirm.stashSwitchAndPop,
          strings.stashConfirm.stashAndSwitch,
        ],
      );

      await act(async () => buttons[1]?.click());
      assert.strictEqual(store.getState().refAsk, undefined);
      assert.deepStrictEqual(posted, [
        {
          type: 'carryCheckout',
          root: '/repo',
          target: { kind: 'branch', name: 'feature' },
          action: 'stash-and-pop',
        },
      ]);

      store.getState().receive({
        type: 'confirmDirtyCheckout',
        root: '/repo',
        target: { kind: 'newBranch', name: 'wip', commit: hash },
      });
      store.getState().answerRef(true);
      assert.deepStrictEqual(posted.at(-1), {
        type: 'carryCheckout',
        root: '/repo',
        target: { kind: 'newBranch', name: 'wip', commit: hash },
        action: 'stash',
      });

      await act(async () => root.unmount());
    });
  });

  test('Files toolbar disables Stash with clear tooltips when unborn, conflicted, empty, or operating', () => {
    const empty = stashButtonOf({ files: [], staged: [] });
    assert.strictEqual(empty.disabled, true);
    assert.strictEqual(empty['data-tip'], strings.stash.noChanges);

    const unborn = stashButtonOf({
      head: undefined,
      headCommit: undefined,
      files: [fileChange('a.ts')],
    });
    assert.strictEqual(unborn.disabled, true);
    assert.strictEqual(unborn['data-tip'], strings.stash.unbornHead);

    const conflicted = stashButtonOf({
      files: [{ ...fileChange('a.ts'), conflict: true }],
    });
    assert.strictEqual(conflicted.disabled, true);
    assert.strictEqual(
      conflicted['data-tip'],
      strings.stash.conflictsPreventStash,
    );

    const busy = stashButtonOf({ files: [fileChange('a.ts')] }, true);
    assert.strictEqual(busy.disabled, true);

    const ready = stashButtonOf({ files: [fileChange('a.ts')] });
    assert.strictEqual(ready.disabled, false);
    assert.strictEqual(ready['data-tip'], strings.stash.open);
  });
});
