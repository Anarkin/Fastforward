import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { userCodeEnv } from '../../../../../tools/git/main/gitCommand';
import { exitedWith } from '../../../../../tools/git/main/run';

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
});
