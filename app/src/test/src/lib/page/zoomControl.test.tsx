import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { strings } from '../../../../lib/shared/strings';
import { noZoom } from '../../../../lib/page/zoom';
import { ZoomControl } from '../../../../lib/page/zoomControl';
import { mounted } from '../../../helpers/mounted';

const drawn = (control: React.ReactNode) =>
  new JSDOM(renderToStaticMarkup(control)).window.document;

suite('Zoom control', () => {
  test('shows the zoom percentage as a reset-zoom button between the zoom-out and zoom-in buttons', async () => {
    let resets = 0;
    let stepped = 0;
    const zoom = {
      ...noZoom,
      percent: 111,
      canZoomOut: true,
      canZoomIn: true,
      zoomBy: (steps: number) => {
        stepped += steps;
      },
      resetZoom: () => {
        resets += 1;
      },
    };
    const page = drawn(<ZoomControl zoom={zoom} />);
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
        [strings.common.resetZoom, false],
        [strings.common.zoomIn, false],
      ],
    );
    await mounted(<ZoomControl zoom={zoom} />, (main) => {
      const percent = main.querySelector<HTMLButtonElement>(
        'button.zoom-percent',
      );
      assert.ok(percent !== null);
      percent.click();
    });
    assert.strictEqual(resets, 1);
    assert.strictEqual(stepped, 0);
  });

  test('disables the button of a way it can zoom no further while keeping the reset button clickable unless zoom is unavailable', () => {
    const atMax = drawn(
      <ZoomControl
        zoom={{ ...noZoom, percent: 300, canZoomOut: true, canZoomIn: false }}
      />,
    );
    assert.deepStrictEqual(
      [...atMax.querySelectorAll('button')].map((button) => button.disabled),
      [false, false, true],
    );
    const unavailable = drawn(<ZoomControl zoom={noZoom} />);
    assert.deepStrictEqual(
      [...unavailable.querySelectorAll('button')].map(
        (button) => button.disabled,
      ),
      [true, true, true],
    );
  });
});
