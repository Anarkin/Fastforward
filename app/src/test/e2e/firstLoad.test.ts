import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { onceFirstLoaded } from './firstLoad';

const settled = () => new Promise((resolve) => setImmediate(resolve));

suite('Asking the main process of an app launched', () => {
  test('asks nothing of the main process until the first page of the app has loaded, as the first evaluate there, run in the middle of a module the app was loading, left Node its performance and its fetch undefined, and the page unloaded, in about 1 launch in 100 on Linux', async () => {
    const { promise: loaded, resolve: load } = Promise.withResolvers<void>();
    const asked: string[] = [];
    onceFirstLoaded(
      {
        firstWindow: () => {
          asked.push('window');
          return Promise.resolve({
            waitForLoadState: (state: 'load') => {
              asked.push(state);
              return loaded;
            },
          });
        },
      },
      () => {
        asked.push('evaluated');
        return Promise.resolve();
      },
    );
    await settled();
    const before = [...asked];
    load();
    await settled();

    assert.deepStrictEqual(
      [before, asked],
      [
        ['window', 'load'],
        ['window', 'load', 'evaluated'],
      ],
    );
  });

  test('asks nothing of an app whose page never loads, nor fails for it', async () => {
    let evaluated = false;
    onceFirstLoaded(
      { firstWindow: () => Promise.reject(new Error('closed')) },
      () => {
        evaluated = true;
        return Promise.resolve();
      },
    );
    await settled();

    assert.strictEqual(evaluated, false);
  });
});
