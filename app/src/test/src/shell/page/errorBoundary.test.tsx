import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act, isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { strings } from '../../../../lib/shared/strings';
import type { ToHost, ToWebview } from '../../../../shell/shared/protocol';
import { Crash, ErrorBoundary } from '../../../../shell/page/errorBoundary';
import { renderedBy } from '../../../helpers/componentFixtures';
import { withStillMediaQueries } from '../../../helpers/mediaQueries';

const noop = () => {};

const listen = () => noop;

function Broken(): React.ReactNode {
  throw new Error('boom');
}

suite('Error boundary', () => {
  test('shows the window as it is while nothing fails', () => {
    const html = renderToStaticMarkup(
      <ErrorBoundary title="Sample" onError={noop} listen={listen} post={noop}>
        <span>window</span>
      </ErrorBoundary>,
    );
    assert.strictEqual(html, '<span>window</span>');
  });

  test('shows a failure to draw the window and a way to reload it, under the title bar to drag the window by', () => {
    const boundary = new ErrorBoundary({
      title: 'Sample 1.2.3',
      onError: noop,
      listen,
      post: noop,
      children: null,
    });
    boundary.state = ErrorBoundary.getDerivedStateFromError(new Error('boom'));
    const html = renderToStaticMarkup(boundary.render());
    assert.match(html, /class="title-bar"/);
    assert.match(html, />Sample 1.2.3<\/span>/);
    assert.match(html, /<div class="error-message">[^<]*boom<\/div>/);
    assert.match(html, /<button[^>]*>Reload<\/button>/);
  });

  test('shows what was thrown when it is no error', () => {
    const html = renderToStaticMarkup(
      <Crash
        title="Sample"
        error="boom"
        onReload={noop}
        listen={listen}
        post={noop}
      />,
    );
    assert.match(html, /<div class="error-message">[^<]*boom<\/div>/);
  });

  test('logs the failure with the components it happened in', () => {
    const logged: string[] = [];
    const boundary = new ErrorBoundary({
      title: 'Sample',
      onError: (message) => logged.push(message),
      listen,
      post: noop,
      children: null,
    });
    const error = new Error('boom');
    error.stack = 'Error: boom\n    at f (webview.js:1:2)';
    boundary.componentDidCatch(error, { componentStack: '\n    at Diff' });
    assert.deepStrictEqual(logged, [
      'Error: boom\n    at f (webview.js:1:2)\n    at Diff',
    ]);
  });

  test('reloads the window on its button', () => {
    let reloads = 0;
    const crash = renderedBy(Crash, {
      title: 'Sample',
      error: new Error('boom'),
      onReload: () => reloads++,
      listen,
      post: noop,
    });
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(crash));
    const body = crash.props.children[1];
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(body));
    const button = body.props.children[1];
    assert.ok(isValidElement<{ onClick: () => void }>(button));
    button.props.onClick();
    assert.strictEqual(reloads, 1);
  });

  test('asks before quitting or closing once the window failed to draw, as the shell asks, naming the unsaved files and saving them on Save All, as the crash screen quit without saving them and never answered the close of a window', async () => {
    const dom = new JSDOM('<!doctype html><main></main>', {
      pretendToBeVisual: true,
    });
    withStillMediaQueries(dom.window);
    const globals = {
      window: dom.window,
      document: dom.window.document,
      Element: dom.window.Element,
      HTMLElement: dom.window.HTMLElement,
      getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
      requestAnimationFrame: dom.window.requestAnimationFrame.bind(dom.window),
      cancelAnimationFrame: dom.window.cancelAnimationFrame.bind(dom.window),
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    const consoleError = console.error;
    console.error = noop;
    try {
      const { createRoot } = await import('react-dom/client');
      const { document } = dom.window;
      const main = document.querySelector('main');
      assert.ok(main);
      const root = createRoot(main, { onCaughtError: noop });
      const handlers = new Set<(message: ToWebview) => void>();
      const posted: ToHost[] = [];
      await act(async () => {
        root.render(
          <ErrorBoundary
            title="Sample"
            onError={noop}
            listen={(handler) => {
              handlers.add(handler);
              return () => handlers.delete(handler);
            }}
            post={(message) => posted.push(message)}
          >
            <Broken />
          </ErrorBoundary>,
        );
      });
      const send = (message: ToWebview) =>
        act(async () => {
          for (const handler of handlers) {
            handler(message);
          }
        });
      const dialog = () => document.querySelector('[role="dialog"]');
      const button = (label: string) =>
        Array.from(document.querySelectorAll('.confirm-button')).find(
          (each) => each.textContent === label,
        );
      assert.ok(document.querySelector('.crash'));
      assert.strictEqual(dialog(), null);
      await send({ type: 'confirmQuit' });
      assert.strictEqual(
        dialog()?.getAttribute('aria-label'),
        strings.confirm.quitTitle,
      );
      assert.strictEqual(document.activeElement, button(strings.confirm.quit));
      await act(async () => {
        button(strings.confirm.cancel)?.dispatchEvent(
          new dom.window.MouseEvent('click', { bubbles: true }),
        );
      });
      assert.strictEqual(dialog(), null);
      const click = (label: string) =>
        act(async () => {
          button(label)?.dispatchEvent(
            new dom.window.MouseEvent('click', { bubbles: true }),
          );
        });
      assert.deepStrictEqual(posted, [{ type: 'cancelQuit' }]);
      posted.length = 0;
      await send({ type: 'confirmQuit' });
      await click(strings.confirm.quit);
      assert.strictEqual(dialog(), null);
      await send({ type: 'confirmQuit', unsaved: ['/a.txt'] });
      assert.match(dialog()?.textContent ?? '', /a\.txt/);
      await click(strings.confirm.saveAll);
      await send({ type: 'confirmQuit', unsaved: ['/a.txt'] });
      await click(strings.confirm.dontSave);
      await send({ type: 'confirmCloseWindow', unsaved: ['/b.txt'] });
      assert.strictEqual(
        dialog()?.getAttribute('aria-label'),
        strings.confirm.closeWindowTitle,
      );
      assert.match(dialog()?.textContent ?? '', /b\.txt/);
      await click(strings.confirm.saveAll);
      await send({ type: 'confirmCloseWindow' });
      await click(strings.confirm.close);
      assert.deepStrictEqual(posted, [
        { type: 'quit' },
        { type: 'quit', save: true },
        { type: 'quit', discard: true },
        { type: 'closeWindow', save: true },
        { type: 'closeWindow' },
      ]);
      posted.length = 0;
      await send({ type: 'confirmQuit' });
      await send({ type: 'confirmQuit', note: 'Still running' });
      assert.deepStrictEqual(posted, []);
      await send({ type: 'confirmCloseWindow' });
      assert.deepStrictEqual(posted, [{ type: 'cancelQuit' }]);
      posted.length = 0;
      await send({ type: 'confirmQuit' });
      assert.deepStrictEqual(posted, [{ type: 'cancelCloseWindow' }]);
      posted.length = 0;
      await click(strings.confirm.cancel);
      assert.deepStrictEqual(posted, [{ type: 'cancelQuit' }]);
      assert.strictEqual(dialog(), null);
      await act(async () => {
        root.unmount();
      });
      assert.strictEqual(handlers.size, 0);
    } finally {
      console.error = consoleError;
      Object.assign(globalThis, saved);
    }
  });
});
