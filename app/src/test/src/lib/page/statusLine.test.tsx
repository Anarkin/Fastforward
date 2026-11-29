import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { StatusLine } from '../../../../lib/page/statusLine';

const page = (html: string) => new JSDOM(html).window.document;

const className = (font: 'monospace' | 'proportional') =>
  page(
    renderToStaticMarkup(<StatusLine font={font}>Col 12</StatusLine>),
  ).querySelector('.column-status')?.className;

suite('Status line', () => {
  test('holds the Chips of a bar in a span of its own, kept in the bar while it says nothing, marked empty', () => {
    const document = page(
      renderToStaticMarkup(
        <StatusLine font="proportional">
          <span className="chip">12</span>
        </StatusLine>,
      ),
    );
    assert.strictEqual(
      document.querySelector('span.column-status > .chip')?.textContent,
      '12',
    );
    assert.strictEqual(
      page(
        renderToStaticMarkup(<StatusLine font="proportional" empty />),
      ).querySelector('.column-status')?.className,
      'column-status empty',
    );
  });

  test('tells screen readers what it says only when it is to announce it, as a line that always shows something would be read at every change', () => {
    const announced = page(
      renderToStaticMarkup(
        <StatusLine font="proportional" announced>
          Reading
        </StatusLine>,
      ),
    );
    const quiet = page(
      renderToStaticMarkup(
        <StatusLine font="proportional">Reading</StatusLine>,
      ),
    );
    assert.strictEqual(
      announced.querySelector('.column-status')?.getAttribute('role'),
      'status',
    );
    assert.strictEqual(quiet.querySelector('[role]'), null);
  });

  test('sets what it says in the monospace font when it says what is written in code, and in the font of the app otherwise', () => {
    assert.strictEqual(className('monospace'), 'column-status monospace');
    assert.strictEqual(className('proportional'), 'column-status');
  });
});
