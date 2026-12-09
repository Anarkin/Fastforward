import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { CommitHistory } from '../../../../../tools/git/page/commitHistory';
import { CrowdLayout } from '../../../../../tools/git/page/crowdLayout';
import {
  freshRowLook,
  keptLooksOf,
  lookIn,
  type RowLook,
} from '../../../../../tools/git/page/commitLooks';
import type { RefInfo } from '../../../../../tools/git/shared/protocol';

const commit = (subject: string, selected = false): RowLook => ({
  kind: 'commit',
  subject,
  author: 'Ann',
  date: '2026-01-01 10:00',
  checkedOut: false,
  selected,
  compareFrom: false,
  bubbles: [],
  lines: undefined,
});

suite('Commit looks', () => {
  test('keeps the look of a row while what it depends on is as it was, so the canvas draws it again only once it changes', () => {
    let built = 0;
    const fresh = (index: number) => {
      built++;
      return commit(`c${index}`);
    };
    const kept = keptLooksOf(undefined, ['history', 'a']);
    const first = lookIn(kept, 1, fresh);
    assert.strictEqual(lookIn(kept, 1, fresh), first);
    assert.strictEqual(keptLooksOf(kept, ['history', 'a']), kept);
    assert.strictEqual(built, 1);
  });

  test('keeps the look of every row a change leaves as it was, so selecting a commit draws again only the rows selected and unselected', () => {
    const kept = keptLooksOf(undefined, ['history', 'c1']);
    const before = [0, 1, 2].map((index) =>
      lookIn(kept, index, (at) => commit(`c${at}`, at === 1)),
    );
    const renewed = keptLooksOf(kept, ['history', 'c2']);
    assert.notStrictEqual(renewed, kept);
    const after = [0, 1, 2].map((index) =>
      lookIn(renewed, index, (at) => commit(`c${at}`, at === 2)),
    );
    assert.strictEqual(after[0], before[0]);
    assert.notStrictEqual(after[1], before[1]);
    assert.notStrictEqual(after[2], before[2]);
    assert.strictEqual(after[2]?.kind === 'commit' && after[2].selected, true);
  });

  test('builds no look for a row the list cannot tell yet', () => {
    const kept = keptLooksOf(undefined, []);
    assert.strictEqual(
      lookIn(kept, 3, () => undefined),
      undefined,
    );
    assert.strictEqual(kept.looks.size, 0);
  });

  test('marks a branch bubble running only for directions that have a drawn count icon', () => {
    const hash = 'a'.repeat(40);
    const history = new CommitHistory(1);
    history.add(0, [
      {
        hash,
        subject: 'tip',
        body: '',
        authorName: 'Ann',
        commitDate: 0,
      },
    ]);
    const runningFor = (
      refs: readonly RefInfo[],
      flags: {
        pulling?: boolean;
        pushing?: boolean;
        pullingBranch?: readonly string[];
        pushingBranch?: readonly string[];
      },
    ) => {
      const look = freshRowLook(0, {
        hasWorkingTree: false,
        workingTree: undefined,
        history,
        offset: 0,
        selected: undefined,
        headCommit: hash,
        around: {
          head: 'main',
          refsByCommit: new Map([[hash, refs]]),
          stashCommits: new Set(),
          bookmarked: new Set(),
          detached: undefined,
        },
        bubbleRows: new CrowdLayout(),
        words: undefined,
        dateFormat: 'ymd',
        pulling: flags.pulling ?? false,
        pushing: flags.pushing ?? false,
        pullingBranch: flags.pullingBranch ?? [],
        pushingBranch: flags.pushingBranch ?? [],
      });
      assert.strictEqual(look?.kind, 'commit');
      return look.bubbles.map((bubble) => [bubble.look.text, bubble.running]);
    };

    assert.deepStrictEqual(
      runningFor(
        [
          {
            kind: 'branch',
            name: 'main',
            commit: hash,
            tracking: { upstream: 'origin/main', ahead: 0, behind: 2 },
          },
          { kind: 'branch', name: 'untracked', commit: hash },
          {
            kind: 'branch',
            name: 'gone',
            commit: hash,
            tracking: { upstream: 'origin/gone', gone: true },
          },
          {
            kind: 'branch',
            name: 'side',
            commit: hash,
            tracking: { upstream: 'origin/side', ahead: 1, behind: 2 },
          },
        ],
        {
          pulling: true,
          pushing: true,
          pullingBranch: ['side'],
          pushingBranch: ['untracked', 'gone', 'side'],
        },
      ),
      [
        ['main', ['pull']],
        ['untracked', []],
        ['gone', []],
        ['side', ['pull', 'push']],
      ],
    );
  });
});
