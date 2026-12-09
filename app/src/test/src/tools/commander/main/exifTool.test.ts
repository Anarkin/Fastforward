import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { suite, test } from 'vitest';
import { exifToolAt } from '../../../../../tools/commander/main/exifTool';

class FakeChild extends EventEmitter {
  readonly stdin = new PassThrough();
  readonly stdout = new PassThrough();
  readonly stderr = new PassThrough();
  readonly pid = 9876;
  exitCode: number | null = null;
  signalCode: NodeJS.Signals | null = null;
  readonly written: string[] = [];
  killed = 0;

  constructor() {
    super();
    this.stdin.setEncoding('utf8');
    this.stdin.on('data', (chunk: string) => {
      this.written.push(chunk);
    });
  }

  kill(): boolean {
    this.killed += 1;
    this.finish(null, 'SIGTERM');
    return true;
  }

  finish(code: number | null = 0, signal: NodeJS.Signals | null = null): void {
    if (this.exitCode !== null || this.signalCode !== null) {
      return;
    }
    this.exitCode = code;
    this.signalCode = signal;
    this.emit('exit', code, signal);
    this.emit('close', code, signal);
  }
}

suite('PersistentExifTool protocol and process lifecycle', () => {
  test('emits -echo4 before job args, rejects Unicode -- variants, and waits for both ready markers', async () => {
    const child = new FakeChild();
    const spawnCalls: { readonly detached: boolean }[] = [];
    const client = exifToolAt('exiftool', {
      platform: 'linux',
      spawnProcess: (_command, _args, options) => {
        spawnCalls.push({ detached: options.detached });
        return child;
      },
      stopProcessTree: () => {
        child.finish(0);
        return Promise.resolve();
      },
    });

    for (const bad of ['--', '\u2212-', '-\u2212', '\u2212\u2212']) {
      await assert.rejects(
        client.run([bad]),
        /unsupported control characters/i,
      );
    }

    let firstSettled = false;
    const first = client.run(['missing.jpg']).then((result) => {
      firstSettled = true;
      return result;
    });
    const second = client.run(['good.jpg']);

    assert.strictEqual(spawnCalls[0]?.detached, true);
    assert.ok(
      child.written
        .join('')
        .includes('-echo4\n{ready1}\nmissing.jpg\n-execute1\n'),
      child.written.join(''),
    );

    child.stdout.write('{ready1}\r\n');
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(firstSettled, false);

    child.stderr.write('Error: File not found - missing.jpg\r\n{ready1}\r\n');
    const firstResult = await first;
    assert.strictEqual(
      firstResult.errors,
      'Error: File not found - missing.jpg\r\n',
    );

    assert.ok(
      child.written
        .join('')
        .includes('-echo4\n{ready2}\ngood.jpg\n-execute2\n'),
      child.written.join(''),
    );
    child.stdout.write('    1 image files updated\r\n{ready2}\r\n');
    child.stderr.write('{ready2}\r\n');
    const secondResult = await second;
    assert.strictEqual(secondResult.errors, '');
    assert.strictEqual(secondResult.output, '    1 image files updated\r\n');

    const disposing = client.dispose();
    child.finish(0);
    await disposing;
  });

  test('lets an active uninterruptible job finish when aborted while aborting queued uninterruptible jobs immediately', async () => {
    const child = new FakeChild();
    let stopped = 0;
    const client = exifToolAt('exiftool', {
      platform: 'win32',
      spawnProcess: () => child,
      stopProcessTree: () => {
        stopped += 1;
        child.finish(0);
        return Promise.resolve();
      },
    });

    const activeAbort = new AbortController();
    const queuedAbort = new AbortController();
    const active = client.run(['-overwrite_original', 'a.jpg'], {
      signal: activeAbort.signal,
      uninterruptible: true,
    });
    const queued = client.run(['-overwrite_original', 'b.jpg'], {
      signal: queuedAbort.signal,
      uninterruptible: true,
    });

    queuedAbort.abort();
    await assert.rejects(
      queued,
      (error: unknown) => error instanceof Error && error.name === 'AbortError',
    );

    activeAbort.abort();
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(stopped, 0);
    assert.strictEqual(child.stdin.destroyed, false);

    child.stdout.write('    1 image files updated\r\n{ready1}\r\n');
    child.stderr.write('{ready1}\r\n');
    const result = await active;
    assert.strictEqual(result.output, '    1 image files updated\r\n');
    assert.strictEqual(stopped, 0);

    const disposing = client.dispose();
    child.finish(0);
    await disposing;
  });

  test('destroys stdin, stops the process tree on interruptible abort, and awaits in-flight stop in dispose', async () => {
    const child = new FakeChild();
    const stoppedChildren: unknown[] = [];
    const spawnCalls: { readonly detached: boolean }[] = [];
    let finishStop: (() => void) | undefined;
    const client = exifToolAt('exiftool', {
      platform: 'win32',
      spawnProcess: (_command, _args, options) => {
        spawnCalls.push({ detached: options.detached });
        return child;
      },
      stopProcessTree: (target) => {
        stoppedChildren.push(target);
        return new Promise<void>((resolve) => {
          finishStop = () => {
            child.finish(1);
            resolve();
          };
        });
      },
    });

    const controller = new AbortController();
    const running = client.run(['-json', 'photo.jpg'], {
      signal: controller.signal,
    });
    assert.strictEqual(spawnCalls[0]?.detached, false);

    controller.abort();
    await assert.rejects(
      running,
      (error: unknown) => error instanceof Error && error.name === 'AbortError',
    );
    assert.strictEqual(child.stdin.destroyed, true);
    assert.strictEqual(stoppedChildren.length, 1);
    assert.strictEqual(stoppedChildren[0], child);

    let disposed = false;
    const disposing = client.dispose().then(() => {
      disposed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(disposed, false);
    finishStop?.();
    await disposing;
    assert.strictEqual(disposed, true);
  });

  test('dispose awaits an active uninterruptible job before shutting down, fails queued jobs, and escalates if hung', async () => {
    const firstChild = new FakeChild();
    let stoppedFirst = 0;
    const graceful = exifToolAt('exiftool', {
      platform: 'win32',
      disposeGraceMilliseconds: 500,
      stopGraceMilliseconds: 100,
      spawnProcess: () => firstChild,
      stopProcessTree: () => {
        stoppedFirst += 1;
        firstChild.finish(1);
        return Promise.resolve();
      },
    });

    const active = graceful.run(['-overwrite_original', 'a.jpg'], {
      uninterruptible: true,
    });
    const queued = graceful.run(['-overwrite_original', 'b.jpg'], {
      uninterruptible: true,
    });
    const disposing = graceful.dispose();
    await assert.rejects(queued, /disposed/i);
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(stoppedFirst, 0);
    assert.strictEqual(
      firstChild.written.join('').includes('-stay_open\nFalse\n'),
      false,
    );

    firstChild.stdout.write('    1 image files updated\r\n{ready1}\r\n');
    firstChild.stderr.write('{ready1}\r\n');
    await active;
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(
      firstChild.written.join('').includes('-stay_open\nFalse\n'),
      true,
    );
    firstChild.finish(0);
    await disposing;
    assert.strictEqual(stoppedFirst, 0);

    const hungChild = new FakeChild();
    let stoppedHung = 0;
    const forced = exifToolAt('exiftool', {
      platform: 'win32',
      disposeGraceMilliseconds: 40,
      stopGraceMilliseconds: 40,
      spawnProcess: () => hungChild,
      stopProcessTree: () => {
        stoppedHung += 1;
        hungChild.finish(1);
        return Promise.resolve();
      },
    });
    const stuck = forced.run(['-overwrite_original', 'stuck.jpg'], {
      uninterruptible: true,
    });
    await forced.dispose();
    await assert.rejects(stuck, /disposed/i);
    assert.strictEqual(stoppedHung, 1);
  });

  test('dispose interrupts active interruptible jobs immediately, escalates ignored stay_open, and falls back to child.kill', async () => {
    const readChild = new FakeChild();
    let stoppedRead = 0;
    const reading = exifToolAt('exiftool', {
      platform: 'win32',
      spawnProcess: () => readChild,
      stopProcessTree: () => {
        stoppedRead += 1;
        return Promise.reject(new Error('taskkill unavailable'));
      },
    });
    const readJob = reading.run(['-json', 'photo.jpg']);
    await reading.dispose();
    await assert.rejects(readJob, /disposed/i);
    assert.strictEqual(stoppedRead, 1);
    assert.strictEqual(readChild.killed, 1);

    const stubbornChild = new FakeChild();
    let releaseStop: (() => void) | undefined;
    let notifyStopStarted: (() => void) | undefined;
    const stopStarted = new Promise<void>((resolve) => {
      notifyStopStarted = resolve;
    });
    let stoppedStubborn = 0;
    const stubborn = exifToolAt('exiftool', {
      platform: 'win32',
      idleMilliseconds: 20,
      stopGraceMilliseconds: 30,
      spawnProcess: () => stubbornChild,
      stopProcessTree: () => {
        stoppedStubborn += 1;
        notifyStopStarted?.();
        return new Promise<void>((resolve) => {
          stubbornChild.finish(1);
          releaseStop = resolve;
        });
      },
    });
    const ok = stubborn.run(['-ver']);
    stubbornChild.stdout.write('13.65\r\n{ready1}\r\n');
    stubbornChild.stderr.write('{ready1}\r\n');
    await ok;
    await stopStarted;
    assert.strictEqual(stoppedStubborn, 1);

    let disposed = false;
    const disposing = stubborn.dispose().then(() => {
      disposed = true;
    });
    await new Promise((resolve) => setTimeout(resolve, 20));
    assert.strictEqual(disposed, false);
    releaseStop?.();
    await disposing;
    assert.strictEqual(disposed, true);
  });
});
