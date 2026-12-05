import * as assert from 'node:assert';
import { suite, test, vi } from 'vitest';
import {
  inputEndWait,
  keptRunning,
  stopEveryGit,
} from '../../../../../tools/git/main/gitProcesses';
import { RunningGits } from '../../../../../tools/git/main/runningGit';
import {
  slowGitWait,
  tellSlowGitTo,
} from '../../../../../tools/git/main/slowGit';
import { strings } from '../../../../../lib/shared/strings';
import { GitChild } from '../../../../../tools/git/main/spawnedGit';

const catFile = ['cat-file', '--batch-command', '-Z'];

function keptGit({ exitsAtEndOfInput }: { exitsAtEndOfInput: boolean }) {
  const sent: string[] = [];
  const child = keptRunning(
    new GitChild(1, (message) => {
      if (message.type === 'input' && message.end) {
        sent.push('end of input');
        if (exitsAtEndOfInput) {
          setImmediate(() =>
            child.receive({ type: 'close', id: 1, code: 0, signal: null }),
          );
        }
      }
      if (message.type === 'stop') {
        sent.push('stop');
        setImmediate(() => {
          child.receive({ type: 'close', id: 1, code: 1, signal: null });
          child.receive({ type: 'stopped', id: 1 });
        });
      }
    }),
  );
  child.receive({ type: 'spawned', id: 1, pid: 4321 });
  const kept = new RunningGits(() => Promise.resolve(child));
  return { child, sent, kept };
}

suite('A git kept running, stopped', () => {
  test('ends a git it kept that answers nothing by closing its input, which git exits on in milliseconds, rather than by stopping it, as taskkill took a third of a second to start on Windows, each git kept making quitting wait for one', async () => {
    const { child, sent, kept } = keptGit({ exitsAtEndOfInput: true });
    await kept.use('git', 'repo', catFile);

    kept.stopAll();
    await stopEveryGit(Infinity);

    assert.deepStrictEqual(sent, ['end of input']);
    assert.strictEqual(child.exitCode, 0);
  });

  test('stops a git it kept that has not exited a while after its input closed, stopping every git waiting for it, as no git the app started may outlive it', async () => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout'] });
    try {
      const { sent, kept } = keptGit({ exitsAtEndOfInput: false });
      await kept.use('git', 'repo', catFile);
      let stopped = false;

      kept.stopAll();
      const stopping = stopEveryGit(Infinity).then(() => {
        stopped = true;
      });
      await vi.advanceTimersByTimeAsync(inputEndWait - 1);
      assert.deepStrictEqual(sent, ['end of input']);
      assert.strictEqual(stopped, false);
      await vi.advanceTimersByTimeAsync(1);
      await stopping;

      assert.ok(sent.includes('stop'));
    } finally {
      vi.useRealTimers();
    }
  });

  test('stops a git it kept at once while it answers, as closing its input would leave it answering a request no longer wanted', async () => {
    const { sent, kept } = keptGit({ exitsAtEndOfInput: false });
    const git = await kept.use('git', 'repo', catFile);
    assert.ok(git);
    const answering = git.request('info HEAD\0', (output) => output.until(0));

    kept.stopAll();
    await assert.rejects(answering);
    await new Promise(setImmediate);

    assert.ok(sent.includes('stop'));
    await stopEveryGit(Infinity);
  });
});

suite('A git kept running, slow', () => {
  test('says in the log how long a request has waited for its turn and how long the one before it has taken to be answered, so a request held up names what held it', async () => {
    vi.useFakeTimers({
      toFake: ['setTimeout', 'clearTimeout', 'performance'],
    });
    const told: string[] = [];
    tellSlowGitTo((line) => told.push(line));
    try {
      const { kept } = keptGit({ exitsAtEndOfInput: true });
      const git = await kept.use('git', 'repo', catFile);
      assert.ok(git);
      const first = git.request('info HEAD\0', (output) => output.until(0));
      const second = git.request('info HEAD\0', (output) => output.until(0));

      await vi.advanceTimersByTimeAsync(slowGitWait);

      assert.deepStrictEqual(told, [
        strings.log.slowKeptGitTurn('cat-file', 'repo', slowGitWait, false),
        strings.log.slowKeptGitAnswer('cat-file', 'repo', slowGitWait, false),
      ]);
      kept.stopAll();
      await Promise.allSettled([first, second]);
      await stopEveryGit(Infinity);
    } finally {
      tellSlowGitTo(() => undefined);
      vi.useRealTimers();
    }
  });
});
