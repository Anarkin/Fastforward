import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { policyOfPage } from '../../../helpers/pageSources';

suite('The page', () => {
  test('lets nothing it shows set where its links lead or send a form anywhere, as it shows content from outside the app', () => {
    const policy = policyOfPage();
    assert.deepStrictEqual(
      [policy.get('base-uri'), policy.get('form-action')],
      [["'none'"], ["'none'"]],
    );
  });

  test('runs no script it does not load from itself, no inline script and no eval, and loads nothing from outside the app, its whole policy as one value, as it renders Markdown and SVG from outside the app', () => {
    assert.deepStrictEqual(Object.fromEntries(policyOfPage()), {
      'default-src': ["'none'"],
      'script-src': ["'self'", "'wasm-unsafe-eval'"],
      'style-src': ["'self'", "'unsafe-inline'"],
      'img-src': ["'self'", 'data:', 'blob:'],
      'media-src': ["'self'"],
      'connect-src': ["'self'", 'data:'],
      'font-src': ["'self'"],
      'base-uri': ["'none'"],
      'form-action': ["'none'"],
    });
  });
});
