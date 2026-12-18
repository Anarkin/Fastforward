import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  SentenceError,
  plainOf,
  type Sentence,
} from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { gitErrorSentence } from '../../../../../lib/main/errorText';
import { gitDirOf } from '../../../../../tools/git/main/gitDir';
import {
  keptRunning,
  stopEveryGit,
  stopGit,
  writingRefs,
} from '../../../../../tools/git/main/gitProcesses';
import { GitChild } from '../../../../../tools/git/main/spawnedGit';
import { Clones } from '../../../../../tools/git/main/clones';
import { collected } from '../../../../../tools/git/page/collections';
import { emptyTabView } from '../../../../../tools/git/page/shownTab';
import { gitDefaults } from '../../../../../tools/git/page/state';
import { recordingLog } from '../../../../helpers/stub';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { waitFor } from '../../../../helpers/fixtures';

let nextChildId = 1;

function fakeGitChild(): {
  readonly child: GitChild;
  readonly finish: () => void;
} {
  const id = nextChildId++;
  const child = new GitChild(id, (message) => {
    if (message.type === 'stop') {
      child.receive({ type: 'close', id, code: null, signal: 'SIGTERM' });
      child.receive({ type: 'stopped', id });
    }
  });
  return {
    child,
    finish: () => child.receive({ type: 'close', id, code: 0, signal: null }),
  };
}

function namedParts(value: Sentence) {
  return typeof value === 'string'
    ? []
    : value.filter((part) => typeof part !== 'string');
}

suite('Git hardening regressions', () => {
  test('renders commit hashes with hashed() in checkout and leftBehind notices and preserves Sentence errors for overwrite and discard refusals', () => {
    const commitFail = strings.messages.couldNotCheckOut(
      'abc1234',
      'dirty',
      true,
    );
    assert.deepStrictEqual(namedParts(commitFail), [
      { name: 'abc1234', hash: true },
    ]);
    const branchFail = strings.messages.couldNotCheckOut('main', 'dirty');
    assert.deepStrictEqual(namedParts(branchFail), [{ name: 'main' }]);

    const left = strings.messages.leftBehind(2, ['1111111', '2222222'], 0);
    assert.deepStrictEqual(namedParts(left), [
      { name: '1111111', hash: true },
      { name: '2222222', hash: true },
    ]);

    const inTheWay = strings.discard.inTheWay('foo', 'foo/');
    assert.deepStrictEqual(namedParts(inTheWay), [
      { name: 'foo/', path: 'folder' },
      { name: 'foo', path: 'file' },
    ]);
    const err = new SentenceError(strings.overwrites.ignored(['.env']));
    assert.deepStrictEqual(gitErrorSentence(err), err.sentence);
    assert.strictEqual(err.message, plainOf(err.sentence));
    assert.deepStrictEqual(namedParts(strings.discard.binTrimsPath('bad. ')), [
      { name: 'bad. ', path: 'file' },
    ]);
  });

  test('gitDirOf returns undefined when .git is missing or has an empty gitdir pointer', async () => {
    const dir = tempFolder('git-dir-edge');
    try {
      assert.strictEqual(await gitDirOf(dir), undefined);
      fs.writeFileSync(path.join(dir, '.git'), 'gitdir:   \n');
      assert.strictEqual(await gitDirOf(dir), undefined);
      fs.rmSync(path.join(dir, '.git'));
      fs.mkdirSync(path.join(dir, '.git'));
      assert.strictEqual(await gitDirOf(dir), path.join(dir, '.git'));
    } finally {
      removeFolder(dir);
    }
  });

  test('defers Windows ref-lock cleanup while another writer for the same commonDir is active and during stopEveryGit', async () => {
    const dir = tempFolder('git-lock-race');
    try {
      const gitDir = path.join(dir, '.git');
      fs.mkdirSync(gitDir, { recursive: true });
      const lock = path.join(gitDir, 'packed-refs.lock');
      fs.writeFileSync(lock, 'active-writer');
      const now = Date.now();

      const writer = fakeGitChild();
      const fetcher = fakeGitChild();
      keptRunning(writer.child, { cwd: dir, since: now });
      keptRunning(fetcher.child);
      writingRefs.set(fetcher.child, {
        cwd: dir,
        since: now,
        localRefs: false,
      });

      await stopGit(fetcher.child, 'win32');
      assert.strictEqual(fs.existsSync(lock), true);

      writer.finish();
      await waitFor(
        () => !fs.existsSync(lock),
        'deferred ref lock removed after concurrent writer exits',
      );

      fs.writeFileSync(lock, 'shutdown-writer');
      const writer2 = fakeGitChild();
      const fetcher2 = fakeGitChild();
      keptRunning(writer2.child, { cwd: dir, since: Date.now() });
      keptRunning(fetcher2.child);
      writingRefs.set(fetcher2.child, {
        cwd: dir,
        since: Date.now(),
        localRefs: false,
      });
      const stopping = stopEveryGit(5_000);
      await new Promise((resolve) => setTimeout(resolve, 25));
      assert.strictEqual(fs.existsSync(lock), true);
      writer2.finish();
      await stopping;
      if (process.platform === 'win32') {
        assert.strictEqual(fs.existsSync(lock), false);
      }
    } finally {
      removeFolder(dir);
    }
  });

  test('ignores checkCloneTarget when the clone dialog is not open', async () => {
    const posted: unknown[] = [];
    const clones = new Clones(
      recordingLog().log,
      () => 'git',
      {
        post: (message) => posted.push(message),
        open: () => Promise.resolve(),
        track: () => undefined,
        chooseFolder: () => Promise.resolve(undefined),
        clipboardText: () => Promise.resolve(''),
        savedFolder: () => undefined,
        saveFolder: () => undefined,
      },
      new AbortController().signal,
    );
    const targetDir = tempFolder('clone-gate');
    try {
      await clones.receive({
        type: 'checkCloneTarget',
        folder: targetDir,
        name: 'repo',
      });
      assert.deepStrictEqual(posted, []);
    } finally {
      removeFolder(targetDir);
    }
  });

  test('excludes detached worktrees from elsewhere branch collision checks', () => {
    const result = collected({
      ...gitDefaults,
      tab: { ...emptyTabView, root: '/repo/main' },
      worktrees: [
        {
          root: '/repo/main',
          name: 'main',
          folder: 'main',
          main: true,
          missing: false,
        },
        {
          root: '/repo/detached',
          name: 'abc1234',
          folder: 'detached',
          main: false,
          missing: false,
          detached: true,
        },
        {
          root: '/repo/feature',
          name: 'feature',
          folder: 'feature',
          main: false,
          missing: false,
        },
      ],
    });
    assert.strictEqual(result.elsewhere.has('feature'), true);
    assert.strictEqual(result.elsewhere.has('abc1234'), false);
  });
});
