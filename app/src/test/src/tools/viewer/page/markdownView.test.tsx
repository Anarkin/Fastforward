import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import { ShellStore, createShellStore } from '../../../../../shell/page/store';
import { CodeBlocks } from '../../../../../tools/viewer/page/codeBlocks';
import type { CodeLook } from '../../../../../tools/viewer/page/codeCells';
import { documentImagePath } from '../../../../../tools/viewer/page/documentImages';
import {
  MarkdownPane,
  type MarkdownLinks,
} from '../../../../../tools/viewer/page/markdownView';
import type { MarkdownFindControls } from '../../../../../tools/viewer/page/markdownFinds';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import type { FindRange } from '../../../../../lib/shared/textMatches';
import type { DocumentLink } from '../../../../../tools/viewer/page/documentLinks';
import { waitFor } from '../../../../helpers/fixtures';

const images = {
  path: (src: string) => documentImagePath('README.md', src),
  url: (path: string) => `/viewed?file=${encodeURIComponent(path)}`,
};

async function previewing(
  check: (page: {
    readonly preview: Element;
    readonly show: (
      text: string,
      links?: MarkdownLinks,
      find?: MarkdownFindControls,
    ) => Promise<void>;
    readonly turnDark: () => Promise<void>;
    readonly changeRatio: (ratio: number) => Promise<void>;
    readonly resolutionListeners: () => number;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM('<!doctype html><main></main>');
  let dark = false;
  const schemeChanged = new Set<() => void>();
  const resolutionChanged = new Set<() => void>();
  const reported: unknown[] = [];
  const matchMedia = (query: string) => ({
    matches: query.includes('prefers-color-scheme') ? dark : false,
    addEventListener: (_type: string, listener: () => void) => {
      if (query.startsWith('(resolution:')) {
        resolutionChanged.add(listener);
      } else {
        schemeChanged.add(listener);
      }
    },
    removeEventListener: (_type: string, listener: () => void) => {
      if (query.startsWith('(resolution:')) {
        resolutionChanged.delete(listener);
      } else {
        schemeChanged.delete(listener);
      }
    },
  });
  Reflect.set(dom.window, 'matchMedia', matchMedia);
  Reflect.set(dom.window, 'devicePixelRatio', 1);
  dom.window.Range.prototype.getBoundingClientRect = () =>
    new dom.window.DOMRect(0, 0, 10, 10);
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Node: dom.window.Node,
    getComputedStyle: (element: Element) =>
      dom.window.getComputedStyle(element),
    matchMedia,
    reportError: (error: unknown) => reported.push(error),
    requestAnimationFrame: (frame: () => void) => setTimeout(frame),
    cancelAnimationFrame: (frame: ReturnType<typeof setTimeout>) =>
      clearTimeout(frame),
    devicePixelRatio: 1,
    ResizeObserver: class {
      observe(): void {}
      disconnect(): void {}
    },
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
    const shell = createShellStore(() => undefined);
    await check({
      preview: main,
      show: async (text, links, find) => {
        await act(async () => {
          root.render(
            <ShellStore value={shell}>
              <MarkdownPane
                text={text}
                images={images}
                links={links}
                find={find}
              />
            </ShellStore>,
          );
        });
        await waitFor(async () => {
          await act(() => new Promise((resolve) => setTimeout(resolve, 10)));
          return main.querySelector('.markdown')?.hasChildNodes() ?? false;
        }, 'the preview');
      },
      turnDark: () =>
        act(async () => {
          dark = true;
          for (const changed of Array.from(schemeChanged)) {
            changed();
          }
        }),
      changeRatio: (ratio) =>
        act(async () => {
          Reflect.set(dom.window, 'devicePixelRatio', ratio);
          Reflect.set(globalThis, 'devicePixelRatio', ratio);
          for (const changed of Array.from(resolutionChanged)) {
            changed();
          }
        }),
      resolutionListeners: () => resolutionChanged.size,
    });
    await act(async () => {
      root.unmount();
    });
    assert.strictEqual(resolutionChanged.size, 0);
    assert.deepStrictEqual(reported, []);
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Markdown preview', () => {
  test('loads the images of a document again once the colors switch between light and dark, as its blocks are drawn anew in the new colors', async () => {
    await previewing(async ({ preview, show, turnDark }) => {
      const logo = images.url('docs/logo.png');
      await show('![logo](docs/logo.png)');
      assert.strictEqual(
        preview.querySelector('img')?.getAttribute('src'),
        logo,
      );
      await turnDark();
      assert.strictEqual(
        preview.querySelector('img')?.getAttribute('src'),
        logo,
      );
    });
  });

  test('sanitizes a document with a DOMPurify of its own, so the hooks Mermaid adds to the one it shares leave its links opening in the browser, and its own hooks leave the images of a diagram be', async () => {
    await previewing(async ({ preview, show }) => {
      await show('Loaded.');
      const { default: shared } = await import('dompurify');
      const kept = 'data-temp-href-target';
      shared.addHook('beforeSanitizeAttributes', (node) => {
        if (node.tagName === 'A' && node.hasAttribute('target')) {
          node.setAttribute(kept, node.getAttribute('target') ?? '');
        }
      });
      shared.addHook('afterSanitizeAttributes', (node) => {
        const target = node.getAttribute(kept);
        if (target !== null) {
          node.setAttribute('target', target);
          node.removeAttribute(kept);
        }
      });
      try {
        await show('<a href="https://example.com" target="_self">Docs</a>');
        assert.strictEqual(
          preview.querySelector('a')?.getAttribute('target'),
          '_blank',
        );
        assert.strictEqual(
          shared.sanitize('<img src="data:image/png;base64,AA">'),
          '<img src="data:image/png;base64,AA">',
        );
      } finally {
        shared.removeAllHooks();
      }
    });
  });
  test('follows a link to a file or a folder by the path it names from the document and the heading after its #, and stays in the document for a link to one of its own headings, the page navigating nowhere', async () => {
    await previewing(async ({ preview, show }) => {
      const followed: DocumentLink[] = [];
      await show(
        [
          '# Top',
          '',
          '[top](#top) [same](guide.md#top) [other](../FEATURES.md#common-app) [folder](../app/)',
        ].join('\n'),
        {
          document: 'C:/Code/docs/guide.md',
          follow: (link) => followed.push(link),
        },
      );
      const view = preview.ownerDocument.defaultView;
      assert.ok(view);
      for (const link of preview.querySelectorAll('a')) {
        const event = new view.MouseEvent('click', {
          bubbles: true,
          cancelable: true,
          button: 0,
        });
        await act(async () => {
          link.dispatchEvent(event);
        });
        assert.strictEqual(event.defaultPrevented, true, link.textContent);
      }
      assert.deepStrictEqual(followed, [
        { path: 'C:/Code/FEATURES.md', anchor: 'common-app' },
        { path: 'C:/Code/app', anchor: '' },
      ]);
      assert.strictEqual(
        preview.querySelector('h1')?.getAttribute('data-anchor'),
        'top',
      );
    });
  });

  test('recomputes code block look and dotLook when devicePixelRatio changes and unsubscribes on unmount', async () => {
    class FakeOffscreen {
      getContext() {
        return {
          font: '',
          measureText: () => ({ width: 7.2 }),
        };
      }
    }
    const seenLooks: (CodeLook | undefined)[] = [];
    const relookedSpy = vi
      .spyOn(CodeBlocks.prototype, 'relooked')
      .mockImplementation(function (
        this: CodeBlocks,
        look: CodeLook | undefined,
      ) {
        seenLooks.push(look);
      });
    vi.stubGlobal('OffscreenCanvas', FakeOffscreen);
    try {
      await previewing(
        async ({ preview, show, changeRatio, resolutionListeners }) => {
          const style = preview.ownerDocument.createElement('style');
          style.textContent = 'code { font: 12px monospace; }';
          preview.ownerDocument.head.append(style);
          await show('```\nconst a = 1;\n```\n');
          await waitFor(
            () => seenLooks.some((look) => look !== undefined),
            'initial code block look',
          );
          const initial = seenLooks.findLast((look) => look !== undefined);
          assert.ok(initial?.dotLook !== undefined);
          assert.strictEqual(initial.dotLook.pixel, 1);
          assert.ok(resolutionListeners() >= 2);

          seenLooks.length = 0;
          await changeRatio(1.25);
          const updated = seenLooks.findLast((look) => look !== undefined);
          assert.ok(updated?.dotLook !== undefined);
          assert.strictEqual(updated.dotLook.pixel, 0.8);
          assert.notDeepStrictEqual(updated.dotLook, initial.dotLook);
        },
      );
    } finally {
      relookedSpy.mockRestore();
      vi.unstubAllGlobals();
    }
  });

  test('delegates Markdown regex searches to findPattern asynchronously and cancels stale replies', async () => {
    await previewing(async ({ show }) => {
      const counts: number[] = [];
      const calls: {
        readonly texts: readonly string[];
        readonly query: string;
        readonly reply: (ranges: readonly (readonly FindRange[])[]) => void;
        cancelled: boolean;
      }[] = [];
      const findPattern: NonNullable<MarkdownFindControls['findPattern']> = (
        texts,
        query,
        _options,
        onFound,
      ) => {
        const entry = {
          texts,
          query,
          reply: onFound,
          cancelled: false,
        };
        calls.push(entry);
        return () => {
          entry.cancelled = true;
        };
      };

      await show('alpha beta\n\ngamma 123', undefined, {
        query: '(a+)+$',
        options: { ...plainSearch, regex: true },
        current: 0,
        jump: 0,
        onFound: (count) => counts.push(count),
        findPattern,
      });
      assert.strictEqual(calls.length, 1);
      assert.strictEqual(calls[0]?.texts.includes('alpha beta'), true);
      assert.strictEqual(calls[0]?.texts.includes('gamma 123'), true);
      assert.strictEqual(counts.length, 0);

      await show('alpha beta\n\ngamma 123', undefined, {
        query: '\\d+',
        options: { ...plainSearch, regex: true },
        current: 0,
        jump: 1,
        onFound: (count) => {
          counts.push(count);
        },
        findPattern,
      });
      assert.strictEqual(calls.length, 2);
      assert.strictEqual(calls[0]?.cancelled, true);

      const gammaIndex = calls[1]?.texts.indexOf('gamma 123') ?? -1;
      assert.ok(gammaIndex >= 0);
      await act(async () => {
        calls[0]?.reply(calls[0].texts.map(() => [{ start: 0, end: 1 }]));
      });
      assert.strictEqual(counts.length, 0);

      await act(async () => {
        calls[1]?.reply(
          calls[1].texts.map((_, index) =>
            index === gammaIndex ? [{ start: 6, end: 9 }] : [],
          ),
        );
      });
      assert.deepStrictEqual(counts, [1]);
    });
  });

  test('reveals async Markdown regex matches only when jump changed and never on theme or restored renders', async () => {
    await previewing(async ({ preview, show, turnDark }) => {
      preview.classList.add('viewer-body');
      const calls: {
        readonly texts: readonly string[];
        readonly reply: (ranges: readonly (readonly FindRange[])[]) => void;
      }[] = [];
      const findPattern: NonNullable<MarkdownFindControls['findPattern']> = (
        texts,
        _query,
        _options,
        onFound,
      ) => {
        calls.push({ texts, reply: onFound });
        return () => undefined;
      };
      const md = '<details><summary>fold</summary>\n\ngamma 123\n\n</details>';
      const replyMatch = (call: (typeof calls)[number]) => {
        const idx = call.texts.findIndex((text) => text.includes('gamma 123'));
        assert.ok(idx >= 0);
        call.reply(
          call.texts.map((_, i) => (i === idx ? [{ start: 6, end: 9 }] : [])),
        );
      };

      await show(md, undefined, {
        query: '\\d+',
        options: { ...plainSearch, regex: true },
        current: 0,
        jump: 0,
        onFound: () => undefined,
        findPattern,
      });
      await act(async () => {
        const first = calls.at(-1);
        assert.ok(first !== undefined);
        replyMatch(first);
      });
      const details = preview.querySelector('details');
      assert.ok(details !== null);
      assert.strictEqual(details.hasAttribute('open'), false);

      await show(md, undefined, {
        query: '\\d+',
        options: { ...plainSearch, regex: true },
        current: 0,
        jump: 1,
        onFound: () => undefined,
        findPattern,
      });
      await show(md, undefined, {
        query: '123',
        options: { ...plainSearch, regex: true },
        current: 0,
        jump: 2,
        onFound: () => undefined,
        findPattern,
      });
      await act(async () => {
        const jumpedCall = calls.at(-1);
        assert.ok(jumpedCall !== undefined);
        replyMatch(jumpedCall);
      });
      assert.strictEqual(details.hasAttribute('open'), true);

      details.removeAttribute('open');
      await turnDark();
      await act(async () => {
        const themedCall = calls.at(-1);
        assert.ok(themedCall !== undefined);
        replyMatch(themedCall);
      });
      const themedDetails = preview.querySelector('details');
      assert.ok(themedDetails !== null);
      assert.strictEqual(themedDetails.hasAttribute('open'), false);
    });
  });
});
