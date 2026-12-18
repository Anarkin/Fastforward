import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { describe, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { CommitPopup } from '../../../../../tools/git/page/commitPopup';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import { createGitStore, GitStore } from '../../../../../tools/git/page/store';
import {
  handedWorktrees,
  restoredWorktree,
  tabViewOf,
} from '../../../../../tools/git/page/worktreeViews';
import {
  maxCommitMessage,
  type CommitDetails,
  type GitToHost,
} from '../../../../../tools/git/shared/protocol';

const baseInfo: CommitDetails = {
  branch: 'main',
  headCommit: 'abcdef1234567890abcdef1234567890abcdef12',
  headMessage: 'prev: previous subject\n\nprevious body',
  prefillMessage: undefined,
  merging: false,
  stagedCount: 2,
  hasConflicts: false,
};

async function withCommitPopup(
  options: {
    readonly info?: CommitDetails;
    readonly committing?: boolean;
  },
  run: (context: {
    readonly dom: JSDOM;
    readonly store: ReturnType<typeof createGitStore>;
    readonly posted: GitToHost[];
    readonly main: HTMLElement;
  }) => Promise<void>,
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
    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    const posted: GitToHost[] = [];
    const store = createGitStore((message) => posted.push(message), {
      tab: {
        ...emptyTabView,
        root: '/repo',
        committing: options.committing ?? false,
      },
      commitOpen: true,
    });
    if (options.info !== undefined) {
      store.getState().receive({ type: 'commitInfo', info: options.info });
    }
    await act(async () => {
      root.render(
        <GitStore value={store}>
          <CommitPopup />
        </GitStore>,
      );
    });
    try {
      await run({ dom, store, posted, main });
    } finally {
      await act(async () => root.unmount());
    }
  } finally {
    Object.assign(globalThis, saved);
  }
}

describe('CommitPopup', () => {
  test('updates first-line counter, submits on Ctrl+Enter, and clears draft on success', async () => {
    await withCommitPopup(
      { info: baseInfo },
      async ({ dom, store, posted, main }) => {
        assert.strictEqual(main.querySelector('.commit-target'), null);
        const textarea =
          main.querySelector<HTMLTextAreaElement>('.commit-message');
        assert.ok(textarea);
        assert.strictEqual(dom.window.document.activeElement, textarea);

        const submit = main.querySelector<HTMLButtonElement>(
          'button[type="submit"]',
        );
        assert.ok(submit);
        assert.strictEqual(submit.disabled, true);

        await act(async () => {
          store.getState().setCommitMessage('a'.repeat(73) + '\nbody line');
        });
        const counter = main.querySelector('.commit-count');
        assert.ok(counter);
        assert.strictEqual(
          main.querySelector('.commit-summary') === null,
          true,
        );
        assert.ok(
          Boolean(
            textarea.compareDocumentPosition(counter) &
            dom.window.Node.DOCUMENT_POSITION_FOLLOWING,
          ),
        );
        assert.strictEqual(counter.parentElement?.className, 'commit-meta');
        assert.strictEqual(counter.textContent, '73 / 72');
        assert.ok(counter.classList.contains('over'));
        assert.strictEqual(submit.disabled, false);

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
        assert.deepStrictEqual(posted, [
          {
            type: 'commit',
            root: '/repo',
            message: 'a'.repeat(73) + '\nbody line',
            amend: false,
            noVerify: false,
          },
        ]);

        await act(async () => {
          store.getState().receive({
            type: 'commitResult',
            root: '/repo',
            ok: false,
            error: 'Hook failed',
          });
        });
        assert.strictEqual(store.getState().commitOpen, true);
        assert.strictEqual(
          main.querySelector('.commit-problem')?.textContent,
          'Hook failed',
        );
        assert.strictEqual(
          store.getState().worktreeStates.get('/repo')?.commitDraft?.text,
          'a'.repeat(73) + '\nbody line',
        );

        await act(async () => {
          store.getState().receive({
            type: 'commitResult',
            root: '/repo',
            ok: true,
          });
        });
        assert.strictEqual(store.getState().commitOpen, false);
        assert.strictEqual(
          store.getState().worktreeStates.get('/repo')?.commitDraft,
          undefined,
        );
      },
    );
  });

  test('traps Tab and Shift+Tab across Close, textarea, checkboxes, and action buttons, and guards against double-submit and stale info on reopen', async () => {
    await withCommitPopup(
      { info: baseInfo },
      async ({ dom, store, posted, main }) => {
        const dialog = main.querySelector<HTMLElement>('[role="dialog"]');
        const close = main.querySelector<HTMLButtonElement>('.nav-button');
        const textarea =
          main.querySelector<HTMLTextAreaElement>('.commit-message');
        const checkboxes = Array.from(
          main.querySelectorAll<HTMLInputElement>('input[type="checkbox"]'),
        );
        const submit = main.querySelector<HTMLButtonElement>(
          'button[type="submit"]',
        );
        assert.ok(dialog && close && textarea && submit);
        assert.strictEqual(checkboxes.length, 2);

        await act(async () => {
          store.getState().setCommitMessage('ready');
        });

        assert.strictEqual(dom.window.document.activeElement, textarea);
        const forwardFromTextarea = new dom.window.KeyboardEvent('keydown', {
          key: 'Tab',
          bubbles: true,
          cancelable: true,
        });
        textarea.dispatchEvent(forwardFromTextarea);
        assert.strictEqual(forwardFromTextarea.defaultPrevented, false);

        submit.focus();
        const wrapForward = new dom.window.KeyboardEvent('keydown', {
          key: 'Tab',
          bubbles: true,
          cancelable: true,
        });
        submit.dispatchEvent(wrapForward);
        assert.strictEqual(wrapForward.defaultPrevented, true);
        assert.strictEqual(dom.window.document.activeElement, close);

        const wrapBackward = new dom.window.KeyboardEvent('keydown', {
          key: 'Tab',
          shiftKey: true,
          bubbles: true,
          cancelable: true,
        });
        close.dispatchEvent(wrapBackward);
        assert.strictEqual(wrapBackward.defaultPrevented, true);
        assert.strictEqual(dom.window.document.activeElement, submit);

        await act(async () => {
          checkboxes[1].click();
        });
        assert.strictEqual(checkboxes[1].checked, true);

        await act(async () => {
          store.getState().submitCommit();
          store.getState().submitCommit();
        });
        assert.strictEqual(posted.length, 1);
        assert.strictEqual(store.getState().tab.committing, true);

        await act(async () => {
          store.getState().closeCommit();
          store.getState().receive({
            type: 'commitResult',
            root: '/repo',
            ok: false,
            error: 'Hook output',
          });
        });
        assert.strictEqual(store.getState().commitOpen, true);
        assert.strictEqual(store.getState().tab.committing, false);
        assert.strictEqual(
          main.querySelector('.commit-problem')?.textContent,
          'Hook output',
        );

        await act(async () => {
          store.getState().setCommitMessage('x'.repeat(maxCommitMessage + 1));
          store.getState().submitCommit();
        });
        assert.strictEqual(store.getState().tab.committing, false);
        assert.strictEqual(posted.length, 1);

        await act(async () => {
          store.getState().receive({
            type: 'commitResult',
            root: '/other',
            ok: false,
            error: 'Other worktree error',
          });
        });
        assert.strictEqual(store.getState().tab.commitError, undefined);

        await act(async () => {
          store.getState().openCommit();
        });
        assert.strictEqual(store.getState().tab.commitInfo, undefined);
        assert.strictEqual(store.getState().tab.commitError, undefined);
      },
    );
  });

  test('loads HEAD message when Amend is checked before commitInfo arrives, and clears stale unedited prefill when merge ends', async () => {
    await withCommitPopup({}, async ({ store, main }) => {
      await act(async () => {
        store.getState().setCommitMessage('my draft');
        store.getState().setCommitAmend(true);
      });
      await act(async () => {
        store.getState().receive({ type: 'commitInfo', info: baseInfo });
      });
      assert.strictEqual(
        main.querySelector<HTMLTextAreaElement>('.commit-message')?.value,
        baseInfo.headMessage,
      );
      await act(async () => {
        store.getState().setCommitAmend(false);
      });
      assert.strictEqual(
        main.querySelector<HTMLTextAreaElement>('.commit-message')?.value,
        'my draft',
      );
    });

    await withCommitPopup(
      {
        info: {
          ...baseInfo,
          merging: true,
          prefillMessage: "Merge branch 'feat'",
        },
      },
      async ({ store, main }) => {
        assert.strictEqual(
          main.querySelector<HTMLTextAreaElement>('.commit-message')?.value,
          "Merge branch 'feat'",
        );
        await act(async () => {
          store.getState().receive({
            type: 'commitInfo',
            info: { ...baseInfo, merging: false, prefillMessage: undefined },
          });
        });
        assert.strictEqual(
          main.querySelector<HTMLTextAreaElement>('.commit-message')?.value,
          '',
        );

        await act(async () => {
          store.getState().receive({
            type: 'commitInfo',
            info: { ...baseInfo, prefillMessage: 'template: ' },
          });
        });
        await act(async () => {
          store.getState().setCommitAmend(true);
          store.getState().setCommitAmend(false);
        });
        assert.strictEqual(
          store.getState().worktreeStates.get('/repo')?.commitDraft?.userEdited,
          false,
        );
        assert.strictEqual(
          main.querySelector<HTMLTextAreaElement>('.commit-message')?.value,
          'template: ',
        );
      },
    );
  });

  test('pre-fills HEAD message on Amend, restores saved draft when unchecked, and enables submitting with 0 staged files', async () => {
    await withCommitPopup(
      { info: { ...baseInfo, stagedCount: 0 } },
      async ({ store, posted, main }) => {
        const submit = main.querySelector<HTMLButtonElement>(
          'button[type="submit"]',
        );
        assert.ok(submit);
        await act(async () => {
          store.getState().setCommitMessage('my wip draft');
        });
        assert.strictEqual(submit.disabled, true);
        assert.strictEqual(submit.textContent, strings.commit.commit);

        await act(async () => {
          store.getState().setCommitAmend(true);
        });
        assert.strictEqual(
          main.querySelector<HTMLTextAreaElement>('.commit-message')?.value,
          baseInfo.headMessage,
        );
        assert.strictEqual(submit.disabled, false);
        assert.strictEqual(submit.textContent, strings.commit.amend);

        await act(async () => {
          store.getState().setCommitNoVerify(true);
          store.getState().submitCommit();
        });
        assert.deepStrictEqual(posted, [
          {
            type: 'commit',
            root: '/repo',
            message: baseInfo.headMessage,
            amend: true,
            amends: baseInfo.headCommit,
            noVerify: true,
          },
        ]);

        await act(async () => {
          store.getState().setCommitAmend(false);
        });
        assert.strictEqual(
          main.querySelector<HTMLTextAreaElement>('.commit-message')?.value,
          'my wip draft',
        );
      },
    );
  });

  test('disables Amend on unborn HEAD or during merge, blocks commit on unresolved conflicts, and pre-fills MERGE_MSG', async () => {
    await withCommitPopup(
      {
        info: {
          ...baseInfo,
          headCommit: undefined,
          headMessage: undefined,
        },
      },
      async ({ main }) => {
        const amend = main.querySelector<HTMLInputElement>(
          'input[type="checkbox"]',
        );
        assert.ok(amend);
        assert.strictEqual(amend.disabled, true);
      },
    );

    await withCommitPopup(
      {
        info: {
          ...baseInfo,
          merging: true,
          stagedCount: 0,
          hasConflicts: true,
          prefillMessage: "Merge branch 'feat'",
        },
      },
      async ({ main }) => {
        assert.strictEqual(main.querySelector('.commit-target'), null);
        assert.strictEqual(
          main.querySelector<HTMLTextAreaElement>('.commit-message')?.value,
          "Merge branch 'feat'",
        );
        const amend = main.querySelector<HTMLInputElement>(
          'input[type="checkbox"]',
        );
        const submit = main.querySelector<HTMLButtonElement>(
          'button[type="submit"]',
        );
        assert.strictEqual(amend?.disabled, true);
        assert.strictEqual(submit?.disabled, true);
      },
    );

    await withCommitPopup(
      {
        info: {
          ...baseInfo,
          rebasing: true,
        },
      },
      async ({ store, posted, main }) => {
        await act(async () => {
          store.getState().setCommitMessage('should not commit during rebase');
          store.getState().submitCommit();
        });
        const amend = main.querySelector<HTMLInputElement>(
          'input[type="checkbox"]',
        );
        const submit = main.querySelector<HTMLButtonElement>(
          'button[type="submit"]',
        );
        assert.strictEqual(amend?.disabled, true);
        assert.strictEqual(submit?.disabled, true);
        assert.strictEqual(
          submit?.dataset.tip,
          strings.commit.rebasingPreventCommit,
        );
        assert.deepStrictEqual(posted, []);
      },
    );
  });

  test('preserves draft when closing with Cancel or switching worktrees', async () => {
    await withCommitPopup({ info: baseInfo }, async ({ store, main }) => {
      await act(async () => {
        store.getState().setCommitMessage('keep this draft');
      });
      const cancel = main.querySelector<HTMLButtonElement>(
        'button[type="button"]',
      );
      assert.ok(cancel);
      await act(async () => {
        cancel.click();
      });
      assert.strictEqual(store.getState().commitOpen, false);
      assert.strictEqual(
        store.getState().worktreeStates.get('/repo')?.commitDraft?.text,
        'keep this draft',
      );
      const serialized = tabViewOf(store.getState(), ['/repo']);
      const [[root, view]] = handedWorktrees(serialized);
      assert.strictEqual(root, '/repo');
      const restored = restoredWorktree(
        createGitStore(() => undefined).getState(),
        root,
        view,
      );
      assert.strictEqual(
        restored.worktreeStates?.get('/repo')?.commitDraft?.text,
        'keep this draft',
      );
    });
  });

  test('takes Amend back once another commit was made since it was ticked, keeping what was typed, as that one was written over by the message of the one before', async () => {
    const moved = {
      ...baseInfo,
      headCommit: 'f'.repeat(40),
      headMessage: 'made in a terminal',
    };
    for (const typed of [undefined, 'my wording']) {
      await withCommitPopup({ info: baseInfo }, async ({ store }) => {
        const draft = () =>
          store.getState().worktreeStates.get('/repo')?.commitDraft;
        await act(async () => {
          store.getState().setCommitAmend(true);
          if (typed !== undefined) {
            store.getState().setCommitMessage(typed);
          }
          store.getState().receive({ type: 'commitInfo', info: baseInfo });
        });
        assert.strictEqual(draft()?.amend, true);
        await act(async () => {
          store.getState().receive({ type: 'commitInfo', info: moved });
        });
        assert.strictEqual(draft()?.amend, false);
        assert.strictEqual(draft()?.text, typed ?? '');
        await act(async () => {
          store.getState().setCommitAmend(true);
        });
        assert.strictEqual(draft()?.text, moved.headMessage);
        assert.strictEqual(draft()?.amends, moved.headCommit);
      });
    }
  });

  test('preserves commitDraft.amends across view serialization and restoration so a moved HEAD does not silently amend', async () => {
    await withCommitPopup({ info: baseInfo }, async ({ store }) => {
      await act(async () => {
        store.getState().setCommitAmend(true);
        store.getState().setCommitMessage('edited for old head');
      });
      const serialized = tabViewOf(store.getState(), ['/repo']);
      const [[root, view]] = handedWorktrees(serialized);
      const nextStore = createGitStore(() => undefined);
      nextStore.getState().receive({
        type: 'worktrees',
        worktree: '/repo',
        worktrees: [],
      });
      nextStore.setState(restoredWorktree(nextStore.getState(), root, view));
      assert.strictEqual(
        nextStore.getState().worktreeStates.get('/repo')?.commitDraft?.amends,
        baseInfo.headCommit,
      );
      nextStore.getState().receive({
        type: 'commitInfo',
        info: {
          ...baseInfo,
          headCommit: 'f'.repeat(40),
          headMessage: 'newer head',
        },
      });
      const after = nextStore
        .getState()
        .worktreeStates.get('/repo')?.commitDraft;
      assert.strictEqual(after?.amend, false);
      assert.strictEqual(after?.amends, undefined);
      assert.strictEqual(after?.text, 'edited for old head');
    });
  });

  test('restores focus to the commit message textarea when submitting fails and controls re-enable', async () => {
    await withCommitPopup({ info: baseInfo }, async ({ dom, store, main }) => {
      const textarea =
        main.querySelector<HTMLTextAreaElement>('.commit-message');
      assert.ok(textarea);
      await act(async () => {
        store.getState().setCommitMessage('hook will fail');
        store.getState().submitCommit();
      });
      textarea.blur();
      assert.notStrictEqual(dom.window.document.activeElement, textarea);
      await act(async () => {
        store.getState().receive({
          type: 'commitResult',
          root: '/repo',
          ok: false,
          error: 'pre-commit hook failed',
        });
      });
      assert.strictEqual(dom.window.document.activeElement, textarea);
    });
  });

  test('displays a length error when a prefilled or amended commit message exceeds maxCommitMessage', async () => {
    await withCommitPopup(
      {
        info: {
          ...baseInfo,
          prefillMessage: 'x'.repeat(65_537),
        },
      },
      async ({ main }) => {
        const submit = main.querySelector<HTMLButtonElement>(
          'button[type="submit"]',
        );
        assert.strictEqual(submit?.disabled, true);
        assert.strictEqual(
          main.querySelector('.commit-problem')?.textContent,
          strings.commit.messageTooLong(65_536),
        );
      },
    );
  });
});
