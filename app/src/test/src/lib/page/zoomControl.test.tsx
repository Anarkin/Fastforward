import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { strings } from '../../../../lib/shared/strings';
import { noZoom } from '../../../../lib/page/zoom';
import { ZoomControl } from '../../../../lib/page/zoomControl';

const drawn = (control: React.ReactNode) =>
  new JSDOM(renderToStaticMarkup(control)).window.document;

suite('Zoom control', () => {
  test('shows the zoom between a button that zooms out and one that zooms in, the percent itself no button', () => {
    const page = drawn(
      <ZoomControl
        zoom={{ ...noZoom, percent: 111, canZoomOut: true, canZoomIn: true }}
      />,
    );
    assert.strictEqual(
      page.body.textContent,
      `${strings.symbols.zoomOut}111%${strings.symbols.zoomIn}`,
    );
    assert.deepStrictEqual(
      [...page.querySelectorAll('button')].map((button) => [
        button.getAttribute('aria-label'),
        button.disabled,
      ]),
      [
        [strings.common.zoomOut, false],
        [strings.common.zoomIn, false],
      ],
    );
  });

  test('disables the button of a way it can zoom no further', () => {
    const page = drawn(
      <ZoomControl
        zoom={{ ...noZoom, percent: 300, canZoomOut: true, canZoomIn: false }}
      />,
    );
    assert.deepStrictEqual(
      [...page.querySelectorAll('button')].map((button) => button.disabled),
      [false, true],
    );
  });
});
