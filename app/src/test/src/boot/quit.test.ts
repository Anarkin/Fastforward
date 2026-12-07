import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { exitOnFailure, flushBeforeQuit } from '../../../boot/quit';
import { strings } from '../../../lib/shared/strings';

const settle = () => new Promise((resolve) => setImmediate(resolve));

suite('Quitting', () => {
  test('waits for what is being saved before it quits, however it was asked to, as Cmd+Q and app.quit() skip window-all-closed', async () => {
    let quitting: ((event: { preventDefault(): void }) => void) | undefined;
    let quits = 0;
    const app = {
      on: (_event: 'will-quit', listener: typeof quitting) => {
        quitting = listener;
      },
      quit: () => {
        quits += 1;
      },
      releaseSingleInstanceLock: () => {},
      relaunch: () => {},
    };
    const saved = Promise.withResolvers<void>();
    flushBeforeQuit(app, {
      ending: () => {},
      saved: { state: () => saved.promise },
      stopped: { git: () => Promise.resolve() },
    });
    let prevented = 0;
    const event = {
      preventDefault: () => {
        prevented += 1;
      },
    };
    quitting?.(event);
    assert.strictEqual(prevented, 1);
    assert.strictEqual(quits, 0);
    saved.resolve();
    await settle();
    assert.strictEqual(quits, 1);
    quitting?.(event);
    assert.strictEqual(prevented, 1);
  });

  test('waits for what must end before quitting, as an edited file being put back into its archive, before it ends anything else, as quitting killed the put-back and the archive never got the edits', async () => {
    let quitting: ((event: { preventDefault(): void }) => void) | undefined;
    const steps: string[] = [];
    const app = {
      on: (_event: 'will-quit', listener: typeof quitting) => {
        quitting = listener;
      },
      quit: () => steps.push('quit'),
      releaseSingleInstanceLock: () => steps.push('released'),
      relaunch: () => {},
    };
    const waited = Promise.withResolvers<void>();
    flushBeforeQuit(app, {
      waited: { tools: () => waited.promise },
      ending: () => steps.push('ended'),
      saved: { state: () => Promise.resolve() },
      stopped: { git: () => Promise.resolve() },
    });
    quitting?.({ preventDefault: () => {} });
    quitting?.({ preventDefault: () => {} });
    await settle();
    assert.deepStrictEqual(steps, []);
    waited.resolve();
    await settle();
    assert.deepStrictEqual(steps, ['ended', 'released', 'quit']);
  });

  test('lets the app start again once what is being saved is saved, while git may still be finishing a checkout, as the instance started meanwhile found this one running and quit, so starting the app again or restarting into an update opened nothing', async () => {
    let quitting: ((event: { preventDefault(): void }) => void) | undefined;
    const steps: string[] = [];
    const app = {
      on: (_event: 'will-quit', listener: typeof quitting) => {
        quitting = listener;
      },
      quit: () => steps.push('quit'),
      releaseSingleInstanceLock: () => steps.push('released'),
      relaunch: () => {},
    };
    const saved = Promise.withResolvers<void>();
    const stopped = Promise.withResolvers<void>();
    flushBeforeQuit(app, {
      ending: () => {},
      saved: { state: () => saved.promise },
      stopped: { git: () => stopped.promise },
    });
    quitting?.({ preventDefault: () => {} });
    await settle();
    assert.deepStrictEqual(steps, []);
    saved.resolve();
    await settle();
    assert.deepStrictEqual(steps, ['released']);
    stopped.resolve();
    await settle();
    assert.deepStrictEqual(steps, ['released', 'quit']);
  });

  test('lets the tools end what they do once before waiting for what is being saved, saving and quitting once however often it is asked, as the times of the last fetches the git tool writes as it quits were left out of the state saved', async () => {
    let quitting: ((event: { preventDefault(): void }) => void) | undefined;
    const steps: string[] = [];
    const app = {
      on: (_event: 'will-quit', listener: typeof quitting) => {
        quitting = listener;
      },
      quit: () => steps.push('quit'),
      releaseSingleInstanceLock: () => {},
      relaunch: () => {},
    };
    flushBeforeQuit(app, {
      ending: () => steps.push('tools quit'),
      saved: {
        state: () => {
          steps.push('saved');
          return Promise.resolve();
        },
      },
      stopped: { git: () => Promise.resolve() },
    });
    quitting?.({ preventDefault: () => {} });
    quitting?.({ preventDefault: () => {} });
    await settle();
    quitting?.({ preventDefault: () => {} });
    assert.deepStrictEqual(steps, ['tools quit', 'saved', 'quit']);
  });

  test('starts the app again once it has quit for a start asked for while it quits, with what that start asked for, once however often it is asked, as such a start handed itself to the app quitting and opened nothing; and leaves a start asked for before quitting to the app running', async () => {
    let quitting: ((event: { preventDefault(): void }) => void) | undefined;
    const relaunched: (readonly string[])[] = [];
    const app = {
      on: (_event: 'will-quit', listener: typeof quitting) => {
        quitting = listener;
      },
      quit: () => {},
      releaseSingleInstanceLock: () => {},
      relaunch: ({ args }: { readonly args: string[] }) => {
        relaunched.push(args);
      },
    };
    const waited = Promise.withResolvers<void>();
    const quit = flushBeforeQuit(app, {
      waited: { tools: () => waited.promise },
      ending: () => {},
      saved: { state: () => Promise.resolve() },
      stopped: { git: () => Promise.resolve() },
    });
    assert.strictEqual(quit.startedAgainAfter(['--', 'first']), false);
    quitting?.({ preventDefault: () => {} });
    assert.strictEqual(quit.startedAgainAfter(['--', 'asked']), true);
    assert.strictEqual(quit.startedAgainAfter(['--', 'again']), true);
    waited.resolve();
    await settle();
    assert.deepStrictEqual(relaunched, [['--', 'asked']]);
  });

  test('logs how long the flush and each of its steps took once it took a second or more, and nothing for a quicker one, so a quit that outlasts the wait for it, as one on a disk that stalled, says which step held it', async () => {
    const lines: string[] = [];
    let clock = 0;
    const flush = async (stateTakes: number) => {
      let quitting: ((event: { preventDefault(): void }) => void) | undefined;
      const app = {
        on: (_event: 'will-quit', listener: typeof quitting) => {
          quitting = listener;
        },
        quit: () => {},
        releaseSingleInstanceLock: () => {},
        relaunch: () => {},
      };
      const tools = Promise.withResolvers<void>();
      const state = Promise.withResolvers<void>();
      const git = Promise.withResolvers<void>();
      const started = clock;
      flushBeforeQuit(
        app,
        {
          waited: { tools: () => tools.promise },
          ending: () => {},
          saved: {
            state: () => state.promise,
            settings: () => Promise.resolve(),
          },
          stopped: { git: () => git.promise },
        },
        (line) => lines.push(line),
        () => clock,
      );
      quitting?.({ preventDefault: () => {} });
      await settle();
      clock = started + 200;
      tools.resolve();
      await settle();
      clock = started + 230;
      git.resolve();
      await settle();
      clock = started + 200 + stateTakes;
      state.resolve();
      await settle();
    };
    await flush(799);
    assert.deepStrictEqual(lines, []);
    await flush(800);
    assert.deepStrictEqual(lines, [
      strings.log.slowQuitFlush(1000, [
        { name: 'tools', milliseconds: 200 },
        { name: 'state', milliseconds: 800 },
        { name: 'settings', milliseconds: 0 },
        { name: 'git', milliseconds: 30 },
      ]),
    ]);
    assert.strictEqual(
      lines[0],
      'Saving and stopping before quitting took 1000 ms: tools 200 ms, state 800 ms, settings 0 ms, git 30 ms',
    );
  });

  test('says why it could not start and exits, as a process left without a window would keep the app from starting again', async () => {
    const exits: number[] = [];
    const said: unknown[] = [];
    const app = { exit: (code: number) => exits.push(code) };
    const failure = new Error('disk full');
    await exitOnFailure(app, Promise.resolve(), (error) => said.push(error));
    assert.deepStrictEqual(exits, []);
    await exitOnFailure(app, Promise.reject(failure), (error) =>
      said.push(error),
    );
    assert.deepStrictEqual(said, [failure]);
    assert.deepStrictEqual(exits, [1]);
  });

  test('releases the single-instance lock and quits even when a quit step rejects or ending throws', async () => {
    let quitting: ((event: { preventDefault(): void }) => void) | undefined;
    const steps: string[] = [];
    const errors: unknown[] = [];
    const app = {
      on: (_event: 'will-quit', listener: typeof quitting) => {
        quitting = listener;
      },
      quit: () => steps.push('quit'),
      releaseSingleInstanceLock: () => steps.push('released'),
      relaunch: () => {},
    };
    flushBeforeQuit(
      app,
      {
        ending: () => {
          throw new Error('ending boom');
        },
        saved: {
          state: () => Promise.reject(new Error('save boom')),
          settings: () => {
            steps.push('settings');
            return Promise.resolve();
          },
        },
        waited: {
          transfers: () => Promise.reject(new Error('wait boom')),
        },
        stopped: {
          git: () => Promise.reject(new Error('stop boom')),
        },
      },
      () => undefined,
      () => 0,
      (error) => errors.push(error),
    );
    quitting?.({ preventDefault: () => {} });
    await settle();
    await settle();
    assert.deepStrictEqual(steps, ['settings', 'released', 'quit']);
    assert.strictEqual(errors.length, 4);
  });
});
