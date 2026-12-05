import * as assert from 'node:assert';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  commandOf,
  slowGitWait,
  tellSlowGitTo,
  timedGit,
} from '../../../../../tools/git/main/slowGit';

const said = (milliseconds: number, ended: boolean) =>
  `${ended ? 'took' : 'waiting'} ${milliseconds}`;

suite('A slow stage of running git', () => {
  let told: string[];

  beforeEach(() => {
    vi.useFakeTimers({ toFake: ['setTimeout', 'clearTimeout', 'performance'] });
    told = [];
    tellSlowGitTo((line) => told.push(line));
  });

  afterEach(() => {
    tellSlowGitTo(() => undefined);
    vi.useRealTimers();
  });

  test('says nothing of a stage that ends before it is slow, as every git would fill the log', async () => {
    const stage = Promise.withResolvers<string>();
    const timed = timedGit(stage.promise, said);
    await vi.advanceTimersByTimeAsync(slowGitWait - 1);
    stage.resolve('answer');

    assert.strictEqual(await timed, 'answer');
    await vi.advanceTimersByTimeAsync(slowGitWait);
    assert.deepStrictEqual(told, []);
  });

  test('says a stage is slow once it has waited long enough, though it never ends, so a git that hangs names its cause in the log', async () => {
    void timedGit(new Promise<never>(() => undefined), said);

    await vi.advanceTimersByTimeAsync(slowGitWait - 1);
    assert.deepStrictEqual(told, []);
    await vi.advanceTimersByTimeAsync(1);
    assert.deepStrictEqual(told, [`waiting ${slowGitWait}`]);
    await vi.advanceTimersByTimeAsync(slowGitWait * 10);
    assert.deepStrictEqual(told, [`waiting ${slowGitWait}`]);
  });

  test('says how long a slow stage took in all once it ends, whether it succeeded or failed', async () => {
    const stage = Promise.withResolvers<string>();
    const timed = timedGit(stage.promise, said);
    await vi.advanceTimersByTimeAsync(slowGitWait + 2500);
    stage.reject(new Error('failed'));

    await assert.rejects(timed, { message: 'failed' });
    assert.deepStrictEqual(told, [
      `waiting ${slowGitWait}`,
      `took ${slowGitWait + 2500}`,
    ]);
  });

  test('names a git by its command, past the options and the config given before it', () => {
    assert.strictEqual(
      commandOf(['-c', 'core.quotePath=false', '--no-pager', 'cat-file', '-Z']),
      'cat-file',
    );
    assert.strictEqual(commandOf(['-c', 'a=b']), 'git');
  });
});
