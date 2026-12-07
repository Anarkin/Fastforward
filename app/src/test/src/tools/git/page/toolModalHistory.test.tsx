import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import { createShellStore, ShellStore } from '../../../../../shell/page/store';
import type {
  GitToHost,
  GitToWebview,
} from '../../../../../tools/git/shared/protocol';
import { GitTool } from '../../../../../tools/git/page/tool';
import { noop } from '../../../../helpers/fixtures';
import { withStillMediaQueries } from '../../../../helpers/mediaQueries';
import { shown, worktree } from './storeFixtures';

class FakeWorker {
  postMessage() {}
  addEventListener() {}
}

class FakeResizeObserver {
  observe() {}
  disconnect() {}
}

suite('Git mouse history with modal dialogs', () => {
  test('ignores mouse Back and Forward buttons while a modal dialog is open and handles them once closed', async () => {
    const dom = new JSDOM('<!doctype html><main></main>', {
      pretendToBeVisual: true,
    });
    withStillMediaQueries(dom.window);
    Reflect.set(dom.window.Element.prototype, 'scrollTo', () => {});
    vi.stubGlobal('window', dom.window);
    vi.stubGlobal('document', dom.window.document);
    vi.stubGlobal('Element', dom.window.Element);
    vi.stubGlobal('HTMLElement', dom.window.HTMLElement);
    vi.stubGlobal(
      'getComputedStyle',
      dom.window.getComputedStyle.bind(dom.window),
    );
    vi.stubGlobal('matchMedia', dom.window.matchMedia);
    vi.stubGlobal('devicePixelRatio', 1);
    vi.stubGlobal('ResizeObserver', FakeResizeObserver);
    vi.stubGlobal('MutationObserver', dom.window.MutationObserver);
    vi.stubGlobal(
      'requestAnimationFrame',
      dom.window.requestAnimationFrame.bind(dom.window),
    );
    vi.stubGlobal(
      'cancelAnimationFrame',
      dom.window.cancelAnimationFrame.bind(dom.window),
    );
    vi.stubGlobal('location', new URL('file:///page/index.html'));
    vi.stubGlobal('Worker', FakeWorker);
    vi.stubGlobal('IS_REACT_ACT_ENVIRONMENT', true);

    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    const posted: GitToHost[] = [];
    const shell = createShellStore(noop);
    let send: (message: GitToWebview) => void = noop;
    try {
      await act(async () => {
        root.render(
          <ShellStore value={shell}>
            <GitTool
              active
              post={(message) => posted.push(message)}
              listen={(handler) => {
                send = handler;
                return noop;
              }}
            />
          </ShellStore>,
        );
      });
      await act(async () => {
        send(shown([worktree('/repo', 'repo')], '/repo', 'g1'));
      });
      posted.length = 0;

      const dialog = dom.window.document.createElement('div');
      dialog.setAttribute('aria-modal', 'true');
      dom.window.document.body.append(dialog);
      act(() => {
        dom.window.dispatchEvent(
          new dom.window.MouseEvent('mouseup', {
            button: 3,
            bubbles: true,
            cancelable: true,
          }),
        );
        dom.window.dispatchEvent(
          new dom.window.MouseEvent('mouseup', {
            button: 4,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.deepStrictEqual(
        posted.filter((message) => message.type === 'navigate'),
        [],
      );

      dialog.remove();
      act(() => {
        dom.window.dispatchEvent(
          new dom.window.MouseEvent('mouseup', {
            button: 3,
            bubbles: true,
            cancelable: true,
          }),
        );
      });
      assert.deepStrictEqual(
        posted.filter((message) => message.type === 'navigate'),
        [{ type: 'navigate', direction: 'back', steps: 1, root: '/repo' }],
      );
    } finally {
      try {
        act(() => {
          root.unmount();
        });
      } finally {
        dom.window.close();
        vi.unstubAllGlobals();
      }
    }
  });
});
