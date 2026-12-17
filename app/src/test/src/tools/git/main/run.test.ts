import * as assert from 'node:assert';
import { EventEmitter } from 'node:events';
import { PassThrough } from 'node:stream';
import { suite, test } from 'vitest';
import { userCodeEnv } from '../../../../../tools/git/main/gitCommand';
import { exitedWith, runGit } from '../../../../../tools/git/main/run';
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
});
