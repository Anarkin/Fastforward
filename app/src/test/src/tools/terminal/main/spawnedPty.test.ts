import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import type { Pty } from '../../../../../tools/terminal/main/sessions';
import { spawnedWith } from '../../../../../tools/terminal/main/spawnedPty';
import type { ShellLaunch } from '../../../../../tools/terminal/main/hostProtocol';

const launch: ShellLaunch = {
  file: 'sh',
  args: [],
  cwd: '/work',
  env: { TERM: 'xterm-256color' },
};

function withPlatform<T>(platform: NodeJS.Platform, run: () => T): T {
  const original = Object.getOwnPropertyDescriptor(process, 'platform');
  Object.defineProperty(process, 'platform', {
    value: platform,
    configurable: true,
  });
  try {
    return run();
  } finally {
    if (original !== undefined) {
      Object.defineProperty(process, 'platform', original);
    }
  }
}

function fakeWindowsPty(ready = false) {
  const log: string[] = [];
  const inSocketErrors: (() => void)[] = [];
  const outSocketErrors: (() => void)[] = [];
  const deferreds: { run(): void }[] = ready
    ? []
    : [{ run: () => log.push('deferred') }];
  let exitListener: ((exit: { readonly exitCode: number }) => void) | undefined;
  const pty: Pty = {
    onData: () => ({ dispose: () => undefined }),
    onExit: (listener) => {
      exitListener = listener;
      return { dispose: () => undefined };
    },
    write: () => undefined,
    resize: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    kill() {
      if (!ready) {
        deferreds.push({ run: () => log.push('deferred-kill') });
        return;
      }
      log.push('pty.kill');
    },
  };
  Object.assign(pty, {
    _isReady: ready,
    _deferreds: deferreds,
    _close() {
      log.push('close');
    },
    _agent: {
      inSocket: {
        on(event: string, listener: () => void) {
          if (event === 'error') {
            inSocketErrors.push(listener);
          }
        },
      },
      outSocket: {
        on(event: string, listener: () => void) {
          if (event === 'error') {
            outSocketErrors.push(listener);
          }
        },
        destroy() {
          log.push('outSocket.destroy');
        },
      },
      _conoutSocketWorker: {
        dispose() {
          log.push('worker.dispose');
        },
      },
      kill() {
        log.push('agent.kill');
      },
    },
  });
  return {
    pty,
    deferreds,
    log,
    inSocketErrors,
    outSocketErrors,
    exit: () => exitListener?.({ exitCode: 0 }),
  };
}

function fakeUnixPty(pid = 4242) {
  const log: string[] = [];
  let exitListener: ((exit: { readonly exitCode: number }) => void) | undefined;
  const pty: Pty & {
    pid: number;
    _close(): void;
    _socket: { destroy(): void };
    _writeStream: { dispose(): void };
  } = {
    pid,
    _close() {
      log.push('close');
    },
    _socket: {
      destroy() {
        log.push('socket.destroy');
      },
    },
    _writeStream: {
      dispose() {
        log.push('writeStream.dispose');
      },
    },
    onData: () => ({ dispose: () => undefined }),
    onExit: (listener) => {
      exitListener = listener;
      return { dispose: () => undefined };
    },
    write: () => undefined,
    resize: () => undefined,
    pause: () => undefined,
    resume: () => undefined,
    kill() {
      log.push('pty.kill');
    },
  };
  return { pty, log, exit: () => exitListener?.({ exitCode: 0 }) };
}

suite('Spawned PTY lifecycle', () => {
  test('kills a Windows ConPTY immediately before ready, clearing deferred calls and disposing the output worker even while running', () => {
    const fake = fakeWindowsPty(false);
    const wrapped = withPlatform('win32', () =>
      spawnedWith(() => fake.pty)(launch, 80, 24),
    );
    wrapped.kill();
    assert.deepStrictEqual(fake.deferreds, []);
    assert.ok(fake.outSocketErrors.length >= 1);
    assert.deepStrictEqual(fake.log, [
      'close',
      'agent.kill',
      'worker.dispose',
      'outSocket.destroy',
    ]);
  });

  test('disposes the Windows output worker when killing an already ready running shell', () => {
    const fake = fakeWindowsPty(true);
    const wrapped = withPlatform('win32', () =>
      spawnedWith(() => fake.pty)(launch, 80, 24),
    );
    wrapped.kill();
    assert.ok(fake.log.includes('agent.kill'));
    assert.ok(fake.log.includes('worker.dispose'));
  });

  test('closes Unix PTY handles and signals the process group with SIGHUP on kill, falling back to the child pid only if group signaling fails', () => {
    const signals: [number, string | number | undefined][] = [];
    let failGroup = false;
    const killSpy = vi.spyOn(process, 'kill').mockImplementation((pid, sig) => {
      signals.push([pid, sig]);
      if (failGroup && pid < 0) {
        throw new Error('ESRCH');
      }
      return true;
    });
    try {
      const primary = fakeUnixPty(5150);
      const wrappedPrimary = withPlatform('linux', () =>
        spawnedWith(() => primary.pty)(launch, 80, 24),
      );
      wrappedPrimary.kill();
      assert.deepStrictEqual(primary.log, [
        'close',
        'socket.destroy',
        'writeStream.dispose',
      ]);
      assert.deepStrictEqual(signals, [[-5150, 'SIGHUP']]);

      signals.length = 0;
      failGroup = true;
      const fallback = fakeUnixPty(5151);
      const wrappedFallback = withPlatform('linux', () =>
        spawnedWith(() => fallback.pty)(launch, 80, 24),
      );
      wrappedFallback.kill();
      assert.deepStrictEqual(fallback.log, [
        'close',
        'socket.destroy',
        'writeStream.dispose',
      ]);
      assert.deepStrictEqual(signals, [
        [-5151, 'SIGHUP'],
        [5151, 'SIGHUP'],
      ]);
    } finally {
      killSpy.mockRestore();
    }
  });

  test('closes Unix PTY handles without signaling any pid on close or kill after natural exit', () => {
    const signals: [number, string | number | undefined][] = [];
    const killSpy = vi.spyOn(process, 'kill').mockImplementation((pid, sig) => {
      signals.push([pid, sig]);
      return true;
    });
    try {
      const closed = fakeUnixPty(6260);
      const wrappedClosed = withPlatform('darwin', () =>
        spawnedWith(() => closed.pty)(launch, 80, 24),
      );
      closed.exit();
      assert.ok(wrappedClosed.close !== undefined);
      wrappedClosed.close();
      assert.deepStrictEqual(closed.log, [
        'close',
        'socket.destroy',
        'writeStream.dispose',
      ]);
      assert.deepStrictEqual(signals, []);

      const killed = fakeUnixPty(6261);
      const wrappedKilled = withPlatform('darwin', () =>
        spawnedWith(() => killed.pty)(launch, 80, 24),
      );
      killed.exit();
      wrappedKilled.kill();
      assert.deepStrictEqual(killed.log, [
        'close',
        'socket.destroy',
        'writeStream.dispose',
      ]);
      assert.deepStrictEqual(signals, []);
    } finally {
      killSpy.mockRestore();
    }
  });

  test('guards Windows outSocket errors immediately, runs live deferred resizes, and swallows deferred resize errors after exit', () => {
    const raw = fakeWindowsPty(false);
    let mode: 'ok' | 'throw' = 'ok';
    raw.pty.resize = () => {
      raw.deferreds.push({
        run: () => {
          if (mode === 'throw') {
            throw new Error('Cannot resize a pty that has already exited');
          }
          raw.log.push('deferred-resize');
        },
      });
    };
    const wrapped = withPlatform('win32', () =>
      spawnedWith(() => raw.pty)(launch, 80, 24),
    );
    assert.strictEqual(raw.outSocketErrors.length, 1);

    wrapped.resize(100, 30);
    const liveEntry = raw.deferreds.pop();
    assert.ok(liveEntry !== undefined);
    liveEntry.run();
    assert.deepStrictEqual(raw.log, ['deferred-resize']);

    mode = 'throw';
    wrapped.resize(110, 35);
    const throwingEntry = raw.deferreds.pop();
    assert.ok(throwingEntry !== undefined);
    assert.doesNotThrow(() => throwingEntry.run());

    mode = 'ok';
    wrapped.resize(120, 40);
    const exitedEntry = raw.deferreds.pop();
    assert.ok(exitedEntry !== undefined);
    Reflect.set(Reflect.get(raw.pty, '_agent'), '_exitCode', 0);
    assert.doesNotThrow(() => exitedEntry.run());
    assert.deepStrictEqual(raw.log, ['deferred-resize']);
  });
});
