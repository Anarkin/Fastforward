import * as assert from 'node:assert';
import { Worker } from 'node:worker_threads';
import * as os from 'node:os';
import { spawn } from 'node-pty';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { flowLimits } from '../../../../../tools/terminal/main/flowControl';
import type {
  HostEvent,
  ShellLaunch,
} from '../../../../../tools/terminal/main/hostProtocol';
import { PtyHost } from '../../../../../tools/terminal/main/sessions';
import { spawnedWith } from '../../../../../tools/terminal/main/spawnedPty';
import { windowsPtyOf } from '../../../../../tools/terminal/main/windowsPty';
import { realTimer } from '../../../../../lib/main/timer';
import { waitFor } from '../../../../helpers/fixtures';

const windows = process.platform === 'win32';

const launch = (args: readonly string[]): ShellLaunch => ({
  file: 'cmd.exe',
  args,
  cwd: os.tmpdir(),
  env: Object.fromEntries(
    Object.entries(process.env).flatMap(([name, value]) =>
      value === undefined ? [] : [[name, value]],
    ),
  ),
});

function host() {
  const events: HostEvent[] = [];
  const ptyHost = new PtyHost(
    spawnedWith(spawn),
    (event) => events.push(event),
    flowLimits,
    realTimer,
    windowsPtyOf(process.platform, os.release()),
  );
  const start = (id: string, args: readonly string[]) =>
    ptyHost.receive({
      type: 'spawn',
      id,
      launch: launch(args),
      columns: 80,
      rows: 10,
      scrollback: 100,
    });
  const exited = (id: string) =>
    waitFor(
      () => events.some((event) => event.type === 'exited' && event.id === id),
      'the shell to exit',
    );
  return { ptyHost, start, exited };
}

suite.skipIf(!windows)('Shells of Windows as they exit', () => {
  const uncaught: Error[] = [];
  const note = (error: Error) => uncaught.push(error);
  let others: NodeJS.UncaughtExceptionListener[] = [];

  beforeEach(() => {
    uncaught.length = 0;
    others = process.listeners('uncaughtException');
    process.removeAllListeners('uncaughtException');
    process.on('uncaughtException', note);
  });

  afterEach(() => {
    process.off('uncaughtException', note);
    for (const other of others) {
      process.on('uncaughtException', other);
    }
  });

  test('keeps the process of every shell alive while keys are still typed into one that exits', async () => {
    const { ptyHost, start, exited } = host();
    start('1', ['/q', '/k', 'echo ready']);
    await new Promise((resolve) => setTimeout(resolve, 600));
    ptyHost.receive({ type: 'input', id: '1', data: 'exit\r' });
    const typing = setInterval(
      () => ptyHost.receive({ type: 'input', id: '1', data: '\r' }),
      5,
    );
    try {
      await exited('1');
    } finally {
      clearInterval(typing);
      ptyHost.dispose();
    }
    assert.deepStrictEqual(uncaught, []);
  });

  test('ends the thread reading the output of a shell that exited on its own', async () => {
    const seen: string[] = [];
    const emit: unknown = Reflect.get(Worker.prototype, 'emit');
    assert.ok(typeof emit === 'function');
    Reflect.set(
      Worker.prototype,
      'emit',
      function (this: Worker, ...values: unknown[]) {
        if (values[0] === 'online' || values[0] === 'exit') {
          seen.push(values[0]);
        }
        return Reflect.apply(emit, this, values);
      },
    );
    const { ptyHost, start, exited } = host();
    try {
      start('1', ['/c', 'echo ready']);
      await exited('1');
      await waitFor(
        () => seen.includes('exit'),
        'the reader of its output to end',
        5_000,
      );
      assert.deepStrictEqual(seen, ['online', 'exit']);
    } finally {
      Reflect.set(Worker.prototype, 'emit', emit);
      ptyHost.dispose();
    }
  });

  test('ends the thread reading the output of a running idle shell when its tab closes', async () => {
    const seen: string[] = [];
    const emit: unknown = Reflect.get(Worker.prototype, 'emit');
    assert.ok(typeof emit === 'function');
    Reflect.set(
      Worker.prototype,
      'emit',
      function (this: Worker, ...values: unknown[]) {
        if (values[0] === 'online' || values[0] === 'exit') {
          seen.push(values[0]);
        }
        return Reflect.apply(emit, this, values);
      },
    );
    const { ptyHost, start } = host();
    try {
      start('1', ['/q', '/k', 'echo ready']);
      await new Promise((resolve) => setTimeout(resolve, 600));
      ptyHost.receive({ type: 'kill', id: '1' });
      await waitFor(
        () => seen.includes('exit'),
        'the reader of a killed running shell to end',
        5_000,
      );
      assert.deepStrictEqual(uncaught, []);
    } finally {
      Reflect.set(Worker.prototype, 'emit', emit);
      ptyHost.dispose();
    }
  });

  test('ends the thread reading the output when a shell is killed immediately after starting', async () => {
    const seen: string[] = [];
    const emit: unknown = Reflect.get(Worker.prototype, 'emit');
    assert.ok(typeof emit === 'function');
    Reflect.set(
      Worker.prototype,
      'emit',
      function (this: Worker, ...values: unknown[]) {
        if (values[0] === 'online' || values[0] === 'exit') {
          seen.push(values[0]);
        }
        return Reflect.apply(emit, this, values);
      },
    );
    const { ptyHost, start } = host();
    try {
      start('1', ['/q', '/k']);
      ptyHost.receive({ type: 'kill', id: '1' });
      await waitFor(
        () => seen.includes('exit'),
        'the reader of an immediately killed shell to end',
        5_000,
      );
      assert.deepStrictEqual(uncaught, []);
    } finally {
      Reflect.set(Worker.prototype, 'emit', emit);
      ptyHost.dispose();
    }
  });
});
