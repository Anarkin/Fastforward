import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test, vi } from 'vitest';
import { parsePatch } from '../../../../../components/diff/page/diff';
import { imagePanes } from '../../../../../components/diff/page/imagePanes';
import { ImageDiff } from '../../../../../components/diff/page/imagePreview';

suite('Diff rows', () => {
  test('previews an image on both sides inline as side by side, hatching the side it lacks, as an image added inline stood on the half of the old side', () => {
    const [added] = parsePatch(
      [
        'diff --git a/a.png b/a.png',
        'new file mode 100644',
        `index ${'0'.repeat(40)}..${'2'.repeat(40)}`,
        'Binary files /dev/null and b/a.png differ',
      ].join('\n'),
    );
    const origin = { route: '/image', root: '/repo', hash: 'c'.repeat(40) };
    assert.deepStrictEqual(
      imagePanes(origin, added).map((pane) => [
        pane.side,
        pane.url !== undefined,
      ]),
      [
        ['old', false],
        ['new', true],
      ],
    );
    const markup = renderToStaticMarkup(
      <ImageDiff panes={imagePanes(origin, added)} top={36} />,
    );
    assert.match(
      markup,
      /<div class="image-pane filler" style="--diff-row-top:36px"><div class="image-frame"><\/div><\/div>/,
    );
    assert.match(markup, /class="image-pane"/);
  });

  test('renders distinct React keys when old and new image panes resolve to the same URL', async () => {
    const dom = new JSDOM('<!doctype html><main></main>');
    Reflect.set(dom.window, 'matchMedia', () => ({
      matches: false,
      addEventListener: () => undefined,
      removeEventListener: () => undefined,
    }));
    const globals = {
      window: dom.window,
      document: dom.window.document,
      IS_REACT_ACT_ENVIRONMENT: true,
    };
    const saved = Object.fromEntries(
      Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
    );
    Object.assign(globalThis, globals);
    const errors: unknown[] = [];
    const spy = vi
      .spyOn(console, 'error')
      .mockImplementation((...args: unknown[]) => {
        errors.push(args.map(String).join(' '));
      });
    try {
      const { createRoot } = await import('react-dom/client');
      const main = dom.window.document.querySelector('main');
      assert.ok(main !== null);
      const root = createRoot(main);
      const sameUrl = '/image?blob=same';
      await act(async () => {
        root.render(
          <ImageDiff
            panes={[
              { side: 'old', url: sameUrl },
              { side: 'new', url: sameUrl },
            ]}
            top={0}
          />,
        );
      });
      assert.deepStrictEqual(errors, []);
      await act(async () => {
        root.unmount();
      });
    } finally {
      spy.mockRestore();
      Object.assign(globalThis, saved);
    }
  });
});
