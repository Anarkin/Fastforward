import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { endNetworkServiceAfterQuit } from '../../../boot/quitNetwork';
import { strings } from '../../../lib/shared/strings';

function quittingApp() {
  const listeners: (() => void)[] = [];
  return {
    on(_event: 'quit', listener: () => void) {
      listeners.push(listener);
    },
    quit() {
      for (const listener of listeners) {
        listener();
      }
    },
  };
}

suite('Network service ended after the app quit', () => {
  test('starts on macOS, once the app quits, a helper that waits for the app to end and a second more, then ends the network service of this app alone, rather than waiting out the ten seconds Chromium allows while a busy Mac leaves its background threads without the processor or the disk, as ending it inside the quit event had Chromium start it again and report it gone', () => {
    const app = quittingApp();
    const started: { command: string; args: readonly string[] }[] = [];
    const said: string[] = [];
    endNetworkServiceAfterQuit(
      app,
      4242,
      (command, args) => started.push({ command, args }),
      (line) => said.push(line),
    );
    assert.deepStrictEqual(started, []);
    app.quit();
    assert.deepStrictEqual(started, [
      {
        command: '/bin/sh',
        args: [
          '-c',
          'read -r _; sleep 1; exec /usr/bin/pkill -KILL -P 4242 -f utility-sub-type=network.mojom.NetworkService',
        ],
      },
    ]);
    assert.deepStrictEqual(said, [strings.log.networkServiceEndsAfterApp(1)]);
  });

  test('says why when the helper could not start, and lets the app quit', () => {
    const app = quittingApp();
    const said: string[] = [];
    endNetworkServiceAfterQuit(
      app,
      4242,
      () => {
        throw new Error('spawn /bin/sh ENOENT');
      },
      (line) => said.push(line),
    );
    app.quit();
    assert.deepStrictEqual(said, [
      strings.log.endingNetworkServiceFailed('spawn /bin/sh ENOENT'),
    ]);
  });
});
