import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  colorerOf,
  sharedColorer,
  workerPort,
  type SyntaxPort,
} from '../../../../../components/syntax/page/colorer';
import {
  partLines,
  type CodePart,
} from '../../../../../components/syntax/page/parts';
import { waitFor } from '../../../../helpers/fixtures';
import { codeLines, warmsUpTheGrammar } from './fixtures';
import { loadLanguages } from '../../../../../components/syntax/page/grammars';
import {
  serveColoring,
  type FromSyntax,
  type ToSyntax,
} from '../../../../../components/syntax/page/serving';

suite('Coloring away from the page', () => {
  warmsUpTheGrammar();

  test('hands each job of the page the colors of its own lines, and a code block its own, dropping a job stopped', async () => {
    await loadLanguages(['typescript']);
    const slices: (() => void)[] = [];
    let received: ((message: FromSyntax) => void) | undefined;
    const port: SyntaxPort = {
      post: (message: ToSyntax) => serve(message),
      listen: (listener) => {
        received = listener;
      },
    };
    const serve = serveColoring(
      (message) => received?.(message),
      (slice) => slices.push(slice),
    );
    const colorer = colorerOf(port);
    const kept: string[] = [];
    const dropped: string[] = [];
    colorer.color(
      [{ language: 'typescript', lines: ['let kept = 3;'], keys: ['0:0'] }],
      (ranges) => kept.push(...ranges.map(([key]) => key)),
    );
    const stop = colorer.color(
      [{ language: 'typescript', lines: ['let dropped = 4;'], keys: ['1:0'] }],
      (ranges) => dropped.push(...ranges.map(([key]) => key)),
    );
    stop();
    while (slices.length > 0) {
      slices.shift()?.();
    }
    assert.deepStrictEqual([kept, dropped], [['0:0'], []]);
    const code = colorer.code('ts', 'let a;');
    await waitFor(() => slices.length > 0, 'the code to be sliced');
    while (slices.length > 0) {
      slices.shift()?.();
    }
    assert.deepStrictEqual((await code)?.[0]?.[0], {
      start: 0,
      end: 3,
      kind: 'keyword',
    });
  });

  test('puts colors of edited lines worked out before an edit the worker had not seen on the lines the edit moved them to, as they stayed on their old lines and the worker never sent those again', async () => {
    await loadLanguages(['typescript']);
    const slices: (() => void)[] = [];
    const sent: FromSyntax[] = [];
    let received: ((message: FromSyntax) => void) | undefined;
    const serve = serveColoring(
      (message) => sent.push(message),
      (slice) => slices.push(slice),
    );
    const colorer = colorerOf({
      post: (message: ToSyntax) => serve(message),
      listen: (listener) => {
        received = listener;
      },
    });
    const colors: (string | undefined)[] = [];
    const edited = colorer.colorEdited(
      'typescript',
      ['let a = 1;', '"text";', '// note'],
      (part) => {
        if (part !== undefined) {
          for (const [index, ranges] of partLines(part).entries()) {
            colors[part.from + index] = ranges.map(({ kind }) => kind).join();
          }
        }
      },
    );
    const run = async () => {
      await waitFor(() => slices.length > 0, 'the lines to be sliced');
      while (slices.length > 0) {
        slices.shift()?.();
      }
    };
    await run();
    edited.edit(0, 0, ['x;']);
    colors.splice(0, 0, undefined);
    for (const message of sent.splice(0)) {
      received?.(message);
    }
    await run();
    for (const message of sent.splice(0)) {
      received?.(message);
    }
    edited.stop();
    const fresh: string[] = [];
    const stop = colorer.colorParts(
      'typescript',
      ['x;', 'let a = 1;', '"text";', '// note'].join('\n'),
      (part) => {
        if (part !== undefined) {
          for (const [index, ranges] of partLines(part).entries()) {
            fresh[part.from + index] = ranges.map(({ kind }) => kind).join();
          }
        }
      },
    );
    await run();
    for (const message of sent.splice(0)) {
      received?.(message);
    }
    stop();
    assert.deepStrictEqual(colors, fresh);
  });

  test('hands the page the colors of code in parts as they are done, and none once it asked to stop', async () => {
    await loadLanguages(['typescript']);
    let received: ((message: FromSyntax) => void) | undefined;
    const colorer = colorerOf({
      post: (message: ToSyntax) => serve(message),
      listen: (listener) => {
        received = listener;
      },
    });
    const serve = serveColoring((message) => received?.(message));
    const parts: CodePart[] = [];
    colorer.colorParts('ts', codeLines(3000), (part) => {
      if (part !== undefined) {
        parts.push(part);
      }
    });
    const stopped: (CodePart | undefined)[] = [];
    const stop = colorer.colorParts('ts', 'let a = 1;', (part) =>
      stopped.push(part),
    );
    stop();
    await waitFor(() => parts.at(-1)?.done === true, 'the last part');
    assert.strictEqual(
      parts.reduce((count, part) => count + part.ends.length, 0),
      3001,
    );
    assert.deepStrictEqual(stopped, []);
  });

  test('drops a code block stopped before it is colored, telling the page nothing of it, as a preview left would keep the worker from the diffs', async () => {
    const posted: FromSyntax[] = [];
    let received: ((message: FromSyntax) => void) | undefined;
    const serve = serveColoring((message) => {
      posted.push(message);
      received?.(message);
    });
    const colorer = colorerOf({
      post: (message: ToSyntax) => serve(message),
      listen: (listener) => {
        received = listener;
      },
    });
    const stopping = new AbortController();
    const dropped = colorer.code('ts', 'let dropped = 5;', stopping.signal);
    stopping.abort();
    assert.strictEqual(await dropped, undefined);
    assert.ok(await colorer.code('ts', 'let kept = 6;'));
    assert.deepStrictEqual(
      posted.map((message) => message.type === 'code' && message.job),
      [2],
    );
  });

  test('reports on the page what failed away from it', () => {
    let received: ((message: FromSyntax) => void) | undefined;
    colorerOf({
      post: () => undefined,
      listen: (listener) => {
        received = listener;
      },
    });
    const reported: unknown[] = [];
    const had: unknown = Reflect.get(globalThis, 'reportError');
    Reflect.set(globalThis, 'reportError', (error: unknown) =>
      reported.push(error),
    );
    try {
      received?.({ type: 'failed', message: 'grammar failed to load' });
    } finally {
      Reflect.set(globalThis, 'reportError', had);
    }
    assert.deepStrictEqual(
      reported.map((error) => (error instanceof Error ? error.message : error)),
      ['grammar failed to load'],
    );
  });

  test('reports a failure the worker could not send, such as one as it loads, once, taking it as handled so the browser does not report it again', () => {
    const worker = Object.assign(new EventTarget(), {
      postMessage: () => undefined,
    });
    const failures: unknown[] = [];
    workerPort(worker).listen(
      () => undefined,
      (error) => failures.push(error),
    );
    const uncaught = Object.assign(new Event('error', { cancelable: true }), {
      error: null,
      message: 'Uncaught Error: grammar failed',
    });
    assert.strictEqual(worker.dispatchEvent(uncaught), false);
    assert.deepStrictEqual(
      failures.map((error) => (error instanceof Error ? error.message : error)),
      ['Uncaught Error: grammar failed'],
    );
  });

  test('settles pending jobs and respawns a fresh worker after a fatal worker error or global failed message', async () => {
    const ports: {
      readonly posted: ToSyntax[];
      received?: (message: FromSyntax) => void;
      failed?: (error: unknown) => void;
      closed: number;
    }[] = [];
    const manager = sharedColorer(() => {
      const entry: (typeof ports)[number] = { posted: [], closed: 0 };
      ports.push(entry);
      return {
        post: (message) => entry.posted.push(message),
        listen: (received, failed) => {
          entry.received = received;
          entry.failed = failed;
        },
        close: () => {
          entry.closed += 1;
        },
      };
    });
    const reported: unknown[] = [];
    const had: unknown = Reflect.get(globalThis, 'reportError');
    Reflect.set(globalThis, 'reportError', (error: unknown) =>
      reported.push(error),
    );
    try {
      const first = manager.current();
      const pendingCode = first.code('ts', 'let x = 1;');
      const parts: (CodePart | undefined)[] = [];
      first.colorParts('ts', 'let y = 2;', () => {
        throw new Error('listener broke');
      });
      first.colorParts('ts', 'let w = 4;', (part) => parts.push(part));

      ports[0]?.failed?.(new Error('worker crashed'));
      assert.strictEqual(await pendingCode, undefined);
      assert.deepStrictEqual(parts, [undefined]);
      assert.strictEqual(ports[0]?.closed, 1);
      assert.strictEqual(await first.code('ts', 'let after = 0;'), undefined);
      assert.strictEqual(
        await first.code('ts', 'let after = 1;', new AbortController().signal),
        undefined,
      );

      const second = manager.current();
      assert.notStrictEqual(second, first);
      assert.strictEqual(ports.length, 2);

      const secondPending = second.code('ts', 'let z = 3;');
      ports[1]?.received?.({ type: 'failed', message: 'unhandled in worker' });
      assert.strictEqual(await secondPending, undefined);
      assert.strictEqual(ports[1]?.closed, 1);
      assert.notStrictEqual(manager.current(), second);
      assert.strictEqual(ports.length, 3);

      const third = manager.current();
      const kept = third.code('ts', 'let alive = 1;');
      ports[2]?.received?.({
        type: 'failed',
        job: 99,
        message: 'single job grammar failed',
      });
      assert.strictEqual(ports[2]?.closed, 0);
      assert.strictEqual(manager.current(), third);
      ports[2]?.received?.({
        type: 'code',
        job: 1,
        part: {
          from: 0,
          done: true,
          ends: new Uint32Array([0]),
          ranges: new Uint32Array([]),
        },
      });
      assert.deepStrictEqual(await kept, [[]]);
    } finally {
      Reflect.set(globalThis, 'reportError', had);
    }
  });

  test('stops tracking colorEdited edits after undefined part or stop, drops waiting on color done, and fails workerPort on messageerror', () => {
    const posted: ToSyntax[] = [];
    let received: ((message: FromSyntax) => void) | undefined;
    const colorer = colorerOf({
      post: (message) => posted.push(message),
      listen: (listener) => {
        received = listener;
      },
    });
    const editedParts: (CodePart | undefined)[] = [];
    const session = colorer.colorEdited('unknown', ['a'], (part) =>
      editedParts.push(part),
    );
    received?.({ type: 'code', job: 1, part: undefined });
    posted.length = 0;
    session.edit(0, 1, ['b']);
    session.stop();
    assert.deepStrictEqual(editedParts, [undefined]);
    assert.deepStrictEqual(posted, []);

    const stopColor = colorer.color(
      [{ language: 'typescript', lines: ['let a = 1;'], keys: ['0:0'] }],
      () => undefined,
    );
    received?.({ type: 'done', job: 2 });
    posted.length = 0;
    stopColor();
    assert.deepStrictEqual(posted, []);

    const worker = Object.assign(new EventTarget(), {
      postMessage: () => undefined,
    });
    const failures: unknown[] = [];
    workerPort(worker).listen(
      () => undefined,
      (error) => failures.push(error),
    );
    worker.dispatchEvent(new Event('messageerror'));
    assert.strictEqual(failures.length, 1);
  });
});
