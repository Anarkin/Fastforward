import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, suite, test } from 'vitest';
import { fakeTimer } from '../../../../helpers/fakeTimer';
import { waitFor } from '../../../../helpers/fixtures';
import { recordingLog, failOnErrorsLogged } from '../../../../helpers/stub';
import {
  closeViews,
  openView,
  saveTabs,
  stubMethod,
} from '../../../../helpers/harness';

suite('Git tool fetching by itself', () => {
  const noGit = path.join(os.tmpdir(), 'no-git');

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  afterAll(closeViews);

  test('fetches the active repository first, then the rest in tab order', async () => {
    const [first, second, third] = ['first', 'second', 'third'].map((name) =>
      path.join(os.tmpdir(), `fetched-${name}`),
    );
    const own = await openView(
      log,
      [first, second, third],
      false,
      undefined,
      () => () => undefined,
      noGit,
    );
    await saveTabs(own.store, [first, second, third], second);
    const fetched: unknown[] = [];
    stubMethod(own.view, 'fetchInBackground', (_original, root) => {
      fetched.push(root);
      return Promise.resolve();
    });
    await own.connection.receive({ type: 'setAutoFetch', on: true });
    await waitFor(() => fetched.length === 3, 'a round of fetches');
    assert.deepStrictEqual(fetched, [second, first, third]);
  });

  test('stops AutoFetch timers on quit and does not reschedule on later reloadSettings', async () => {
    const { timer, waiting } = fakeTimer();
    const repo = path.join(os.tmpdir(), 'fetched-quit');
    const own = await openView(log, [repo], false, undefined, timer, noGit);
    const fetched: unknown[] = [];
    stubMethod(own.view, 'fetchInBackground', (_original, root) => {
      fetched.push(root);
      return Promise.resolve();
    });
    await own.connection.receive({ type: 'setAutoFetch', on: true });
    await waitFor(() => waiting().length === 1, 'auto-fetch timer scheduled');

    own.view.quit();
    assert.strictEqual(waiting().length, 0);

    own.view.reloadSettings();
    assert.strictEqual(waiting().length, 0);
    assert.deepStrictEqual(fetched, [repo]);
  });
});
