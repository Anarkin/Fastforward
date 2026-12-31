import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { suite, test } from 'vitest';
import { forgetMonitor } from '../../../../../tools/git/main/fsMonitor';
import { userCodeEnv } from '../../../../../tools/git/main/gitCommand';
import {
  exitedWith,
  keepGitRunningWhile,
  runGit,
  runningGits,
  stopRunningGit,
} from '../../../../../tools/git/main/run';
import { replaceBuiltin } from '../../../../helpers/builtins';

suite('Running git', () => {
  test('takes only the exit codes asked for as success', () => {
    assert.ok(exitedWith({ code: 1 }, [0, 1]));
    assert.ok(!exitedWith({ code: 128 }, [0, 1]));
    assert.ok(!exitedWith({ code: 'ERR_CHILD_PROCESS_STDIO_MAXBUFFER' }, [0]));
  });

  test('fails a git killed by a signal, whose output may be cut short', () => {
    assert.ok(!exitedWith({ code: null }, [0]));
    assert.ok(!exitedWith({}, [0]));
  });

  test('filters and overrides userCodeEnv case-insensitively on Windows while preserving user locale and locks', () => {
    const mixed: NodeJS.ProcessEnv = {
      git_dir: 'elsewhere',
      vscode_git_askpass_node: 'node',
      git_askpass: 'vscode.sh',
      git_terminal_prompt: '1',
      git_advice: '1',
      lc_all: 'de_DE.UTF-8',
      Git_Optional_Locks: '1',
      git_flush: '1',
      KEEP: 'ok',
    };

    const win = userCodeEnv(mixed, 'win32');
    assert.deepStrictEqual(win, {
      lc_all: 'de_DE.UTF-8',
      Git_Optional_Locks: '1',
      git_flush: '1',
      KEEP: 'ok',
      GIT_TERMINAL_PROMPT: '0',
      GIT_ADVICE: '0',
    });

    const posix = userCodeEnv(mixed, 'linux');
    assert.strictEqual(posix.git_dir, 'elsewhere');
    assert.strictEqual(posix.git_terminal_prompt, '1');
    assert.strictEqual(posix.GIT_TERMINAL_PROMPT, '0');
    assert.strictEqual(posix.GIT_ADVICE, '0');
  });

  test('invokes onRetry when runGit retries after a transient config-read failure', async () => {
    const childProcess = process.getBuiltinModule('node:child_process');
    const { spawn } = childProcess;
    let attempts = 0;
    let retries = 0;
    const stderrSeen: string[] = [];
    replaceBuiltin(
      childProcess,
      'spawn',
      (command: string, args: readonly string[], options: object) => {
        if (!args.includes('retry-probe')) {
          return spawn(command, args, options);
        }
        attempts += 1;
        const attempt = attempts;
        const fake = Object.assign(new EventEmitter(), {
          pid: 2_147_483_640 + attempt,
          exitCode: null as number | null,
          signalCode: null as NodeJS.Signals | null,
          stdout: new PassThrough(),
          stderr: new PassThrough(),
          stdin: new PassThrough(),
          kill: () => true,
        });
        queueMicrotask(() => {
          if (attempt === 1) {
            fake.stderr.end(
              "warning: unable to access '.gitconfig': Permission denied\nfatal: unknown error occurred while reading the configuration files\n",
            );
            fake.stdout.end();
            fake.exitCode = 128;
            fake.emit('exit', 128, null);
            fake.emit('close', 128, null);
          } else {
            fake.stderr.end();
            fake.stdout.end('ok');
            fake.exitCode = 0;
            fake.emit('exit', 0, null);
            fake.emit('close', 0, null);
          }
        });
        return fake;
      },
    );
    try {
      const output = await runGit('git', process.cwd(), ['retry-probe'], {
        readsNoRepository: true,
        onErrorOutput: (chunk) => stderrSeen.push(chunk.toString('utf8')),
        onRetry: () => {
          retries += 1;
          stderrSeen.length = 0;
        },
      });
      assert.strictEqual(output, 'ok');
      assert.strictEqual(attempts, 2);
      assert.strictEqual(retries, 1);
      assert.deepStrictEqual(stderrSeen, []);
    } finally {
      replaceBuiltin(childProcess, 'spawn', spawn);
    }
  });

  test('spawns no git process after stopRunningGit stops an in-flight fsmonitor probe', async () => {
    const childProcess = process.getBuiltinModule('node:child_process');
    const { spawn } = childProcess;
    const cwd = `${process.cwd()}-monitor-race`;
    const spawnedArgs: (readonly string[])[] = [];
    let probeFake:
      | (EventEmitter & {
          pid: number;
          exitCode: number | null;
          signalCode: NodeJS.Signals | null;
          stdout: PassThrough;
          stderr: PassThrough;
          stdin: PassThrough;
          kill: () => boolean;
        })
      | undefined;
    replaceBuiltin(
      childProcess,
      'spawn',
      (command: string, args: readonly string[], options: object) => {
        if (!args.includes('core.fsmonitor') && !args.includes('after-probe')) {
          return spawn(command, args, options);
        }
        spawnedArgs.push(args);
        const fake = Object.assign(new EventEmitter(), {
          pid: 2_147_483_630 + spawnedArgs.length,
          exitCode: null as number | null,
          signalCode: null as NodeJS.Signals | null,
          stdout: new PassThrough(),
          stderr: new PassThrough(),
          stdin: new PassThrough(),
          kill: () => {
            if (fake.exitCode === null && fake.signalCode === null) {
              fake.signalCode = 'SIGTERM';
              fake.stdout.end();
              fake.stderr.end();
              queueMicrotask(() => {
                fake.emit('exit', null, 'SIGTERM');
                fake.emit('close', null, 'SIGTERM');
              });
            }
            return true;
          },
        });
        if (args.includes('core.fsmonitor')) {
          probeFake = fake;
        } else {
          queueMicrotask(() => {
            fake.stdout.end('leaked');
            fake.stderr.end();
            fake.exitCode = 0;
            fake.emit('exit', 0, null);
            fake.emit('close', 0, null);
          });
        }
        return fake;
      },
    );
    keepGitRunningWhile(() => true);
    forgetMonitor(cwd);
    try {
      const oneShot = runGit('git', cwd, ['after-probe']);
      const kept = runningGits.use('git', cwd, ['after-probe']);
      await new Promise(setImmediate);
      assert.ok(probeFake !== undefined);
      assert.strictEqual(spawnedArgs.length, 1);

      const failed = assert.rejects(oneShot);
      await stopRunningGit(0);
      await failed;
      assert.strictEqual(await kept, undefined);
      await new Promise(setImmediate);

      assert.strictEqual(
        spawnedArgs.filter((args) => args.includes('after-probe')).length,
        0,
      );
    } finally {
      keepGitRunningWhile(() => false);
      forgetMonitor(cwd);
      replaceBuiltin(childProcess, 'spawn', spawn);
    }
  });

  test('rejects a force-stopped runGit call even when exit code 1 is listed in okExitCodes', async () => {
    const childProcess = process.getBuiltinModule('node:child_process');
    const { spawn } = childProcess;
    replaceBuiltin(
      childProcess,
      'spawn',
      (command: string, args: readonly string[], options: object) => {
        if (!args.includes('stopped-exit-1')) {
          return spawn(command, args, options);
        }
        const fake = Object.assign(new EventEmitter(), {
          pid: 2_147_483_620,
          exitCode: null as number | null,
          signalCode: null as NodeJS.Signals | null,
          stdout: new PassThrough(),
          stderr: new PassThrough(),
          stdin: new PassThrough(),
          kill: () => {
            if (fake.exitCode === null) {
              fake.stdout.end('partial');
              fake.stderr.end();
              fake.exitCode = 1;
              queueMicrotask(() => {
                fake.emit('exit', 1, null);
                fake.emit('close', 1, null);
              });
            }
            return true;
          },
        });
        return fake;
      },
    );
    try {
      const pending = runGit('git', process.cwd(), ['stopped-exit-1'], {
        readsNoRepository: true,
        okExitCodes: [0, 1],
      });
      await new Promise(setImmediate);
      const stopping = stopRunningGit(0);
      await assert.rejects(pending);
      await stopping;
    } finally {
      replaceBuiltin(childProcess, 'spawn', spawn);
    }
  });
});
