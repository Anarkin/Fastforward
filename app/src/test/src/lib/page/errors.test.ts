import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { errorText, uncaughtText } from '../../../../lib/page/errors';

suite('Webview errors', () => {
  test('logs where an error came from', () => {
    const error = new Error('x');
    error.stack = 'Error: x\n    at f (webview.js:1:2)';
    assert.strictEqual(errorText(error), 'Error: x\n    at f (webview.js:1:2)');
  });

  test('logs the message of an error without a stack, or what was thrown', () => {
    const error = new Error('x');
    error.stack = undefined;
    assert.strictEqual(errorText(error), 'x');
    assert.strictEqual(errorText('boom'), 'boom');
  });

  test('logs an error the page did not catch by its error, else its message, but not the notice of a loop of ResizeObserver, which the browser gives when it delivers notifications on the next frame rather than at once and is no error', () => {
    const error = new Error('x');
    error.stack = 'Error: x';
    assert.deepStrictEqual(
      [
        uncaughtText(error, 'Uncaught Error: x'),
        uncaughtText(null, 'Script error.'),
        uncaughtText(
          null,
          'ResizeObserver loop completed with undelivered notifications.',
        ),
        uncaughtText(null, 'ResizeObserver loop limit exceeded'),
      ],
      ['Error: x', 'Script error.', undefined, undefined],
    );
  });
});
