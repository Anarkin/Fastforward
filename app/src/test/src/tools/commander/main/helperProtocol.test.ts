import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { suite, test } from 'vitest';
import {
  helperArguments,
  helperOf,
  lines,
  newHelperAddress,
  validHelperPipe,
} from '../../../../../tools/commander/main/helperProtocol';

class FakeSocket extends EventEmitter {
  destroyed = false;
  setEncoding(): this {
    return this;
  }
  destroy(): this {
    this.destroyed = true;
    return this;
  }
}

suite('The elevated helper of the commander', () => {
  test('finds where to connect and with what in its own arguments only', () => {
    const address = newHelperAddress(process.platform);
    assert.deepStrictEqual(
      helperOf(['app.exe', ...helperArguments(address)]),
      address,
    );
    assert.strictEqual(helperOf(['app.exe', 'C:\\work']), undefined);
    assert.strictEqual(
      helperOf(['app.exe', '--', ...helperArguments(address)]),
      undefined,
    );
    assert.strictEqual(
      helperOf([...helperArguments(address), 'app.exe']),
      undefined,
    );
    assert.strictEqual(
      helperOf([
        'app.exe',
        '--commander-helper=\\\\.\\pipe\\other',
        `--commander-token=${address.token}`,
      ]),
      undefined,
    );
    assert.strictEqual(
      helperOf([
        'app.exe',
        `--commander-helper=${address.pipe}`,
        '--commander-token=short',
      ]),
      undefined,
    );
    assert.notDeepStrictEqual(newHelperAddress(process.platform), address);
    const longTemp = '/var/folders/n6/hn37q6pj7sj_9dmqqc2113800000gn/T';
    assert.ok(
      newHelperAddress('darwin', longTemp).pipe.length < 104,
      'a socket path fits the 104 bytes macOS allows',
    );
  });

  test('validates POSIX helper socket paths as absolute without parent segments or control characters', () => {
    for (const platform of ['linux', 'darwin'] as const) {
      assert.strictEqual(
        validHelperPipe('/tmp/helper-0123456789abcdef.sock', platform),
        true,
      );
      assert.strictEqual(
        validHelperPipe('/tmp/user..1/helper-0123456789abcdef.sock', platform),
        true,
      );
      assert.strictEqual(
        validHelperPipe('relative/helper-0123456789abcdef.sock', platform),
        false,
      );
      assert.strictEqual(
        validHelperPipe('./helper-0123456789abcdef.sock', platform),
        false,
      );
      assert.strictEqual(
        validHelperPipe('/tmp/../helper-0123456789abcdef.sock', platform),
        false,
      );
      assert.strictEqual(
        validHelperPipe('/tmp/\0/helper-0123456789abcdef.sock', platform),
        false,
      );
      assert.strictEqual(
        validHelperPipe('/tmp/\n/helper-0123456789abcdef.sock', platform),
        false,
      );
    }
  });

  test('enforces the line length cap even when an oversized line arrives with a newline in a single chunk', () => {
    const socket = new FakeSocket();
    const received: unknown[] = [];
    lines(socket, (value) => received.push(value), 32);
    socket.emit('data', `${JSON.stringify({ x: 'a'.repeat(100) })}\n`);
    assert.strictEqual(socket.destroyed, true);
    assert.deepStrictEqual(received, []);
  });

  test('stops processing trailing bytes in the same chunk once the line listener stops', () => {
    const socket = new FakeSocket();
    const received: unknown[] = [];
    const stop = lines(
      socket,
      (value) => {
        received.push(value);
        stop();
      },
      32,
    );
    socket.emit('data', `{"token":"ok"}\n${'x'.repeat(200)}\nnot-json\n`);
    assert.strictEqual(socket.destroyed, false);
    assert.deepStrictEqual(received, [{ token: 'ok' }]);
  });
});
