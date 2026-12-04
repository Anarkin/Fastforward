import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { watchConsoleErrors } from './consoleErrors';

suite('Errors a unit test prints', () => {
  test('takes every error printed to the console, as a handler of a page that threw printed its error through jsdom while its test passed', () => {
    const printed: unknown[][] = [];
    const host = { error: (...args: unknown[]) => printed.push(args) };
    const watch = watchConsoleErrors(host);
    host.error(new ReferenceError('Element is not defined'));
    host.error('Warning: an update was not wrapped in act');
    assert.deepStrictEqual(watch.taken(), [
      'ReferenceError: Element is not defined',
      'Warning: an update was not wrapped in act',
    ]);
    assert.deepStrictEqual(watch.taken(), []);
    assert.strictEqual(printed.length, 2);
    watch.stop();
    host.error('after');
    assert.deepStrictEqual(watch.taken(), []);
  });
});
