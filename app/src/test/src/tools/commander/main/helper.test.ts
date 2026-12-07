import * as assert from 'node:assert';
import * as net from 'node:net';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  isRequest,
  runHelper,
  windowsServerMatches,
} from '../../../../../tools/commander/main/helper';
import { newHelperAddress } from '../../../../../tools/commander/main/helperProtocol';
import { waitFor } from '../../../../helpers/fixtures';

suite('Requests to the elevated helper', () => {
  test('takes only a numbered request for a whole path, to list or watch, or to stop watching, as what runs elevated must read no folder relative to where it was started', () => {
    const folder = path.resolve('/secret');
    assert.deepStrictEqual(
      [
        { id: 1, folder },
        { id: 2, folder, watch: true },
        { id: 3, unwatch: true },
        { id: 4, folder: 'relative' },
        { id: 5, folder: '.' },
        { id: 6, folder, watch: false },
        { id: '7', folder },
        { id: 8, folder: 9 },
        { id: 9, unwatch: true, folder },
        null,
      ].map(isRequest),
      [true, true, true, false, false, false, false, false, false, false],
    );
  });

  test('exits without connecting when the pipe or token is invalid or server verification fails', async () => {
    const address = newHelperAddress(process.platform);
    let connected = false;
    const server = net.createServer((socket) => {
      connected = true;
      socket.destroy();
    });
    await new Promise<void>((resolve) => server.listen(address.pipe, resolve));
    try {
      let exits = 0;
      runHelper(
        {
          pipe:
            process.platform === 'win32'
              ? '\\\\.\\pipe\\other-helper'
              : 'relative/helper-0123456789abcdef.sock',
          token: address.token,
        },
        () => Promise.reject(new Error('unused')),
        () => {
          exits += 1;
        },
      );
      runHelper(
        { pipe: address.pipe, token: 'short' },
        () => Promise.reject(new Error('unused')),
        () => {
          exits += 1;
        },
      );
      runHelper(
        address,
        () => Promise.reject(new Error('unused')),
        () => {
          exits += 1;
        },
        undefined,
        () => false,
      );
      await waitFor(() => exits === 3, 'invalid helper starts to exit');
      await new Promise((resolve) => setTimeout(resolve, 30));
      assert.strictEqual(connected, false);
    } finally {
      server.close();
    }
  });

  test.runIf(process.platform === 'win32')(
    'accepts a Windows named pipe only when served by the expected executable or an explicitly allowed parent PID',
    async () => {
      const address = newHelperAddress('win32');
      const server = net.createServer((socket) => socket.destroy());
      const otherExe = path.join(path.dirname(process.execPath), 'other.exe');
      await new Promise<void>((resolve) =>
        server.listen(address.pipe, resolve),
      );
      try {
        assert.strictEqual(
          windowsServerMatches(address.pipe, process.execPath),
          true,
        );
        assert.strictEqual(windowsServerMatches(address.pipe, otherExe), false);
        assert.strictEqual(
          windowsServerMatches(address.pipe, otherExe, process.pid),
          true,
        );
        assert.strictEqual(
          windowsServerMatches(address.pipe, otherExe, process.pid + 1),
          false,
        );
        assert.strictEqual(
          windowsServerMatches(address.pipe, otherExe, 0),
          false,
        );
        assert.strictEqual(
          windowsServerMatches(
            newHelperAddress('win32').pipe,
            process.execPath,
          ),
          false,
        );
      } finally {
        server.close();
      }
    },
  );
});
