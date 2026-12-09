import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { workingTreeHash } from '../../../../../tools/git/shared/protocol';
import type {
  BubbleHit,
  Hit,
  RowHit,
} from '../../../../../tools/git/page/commitHits';
import { boxOf, menuOf, tipOf } from '../../../../../tools/git/page/commitTips';

const dot = { left: 1, top: 55, width: 16, height: 16 };

const row: RowHit = {
  index: 3,
  top: 54,
  height: 54,
  subjectLeft: 26,
  lineWidth: 90,
  bubbles: [],
  merge: dot,
};

const bubbleOf = (
  kind: string,
  text: string,
  { checkedOut = false, cut = false } = {},
): BubbleHit => ({
  left: 20,
  top: 91,
  width: 60,
  height: 16,
  bubble: {
    look: {
      kind,
      text,
      counts: kind === 'branch' ? [{ key: 'pull', count: 2 }] : [],
    },
    checkedOut,
    running: [],
  },
  cut,
});

const onBubble = (bubble: BubbleHit): Hit => ({ kind: 'bubble', row, bubble });

const words = (said: object) => Reflect.get(said, 'data-tip');

suite('Commit tips', () => {
  test('names a merge by what a click on its dot does, and how many commits it folds away', () => {
    const merge: Hit = { kind: 'merge', row, box: dot };
    assert.strictEqual(
      words(
        tipOf(merge, 'm', { lane: 0, color: 0, lines: [], merge: 'expanded' }),
      ),
      'Collapse merge',
    );
    assert.match(
      words(
        tipOf(merge, 'm', {
          lane: 0,
          color: 0,
          lines: [],
          merge: 'collapsed',
          hidden: 3,
        }),
      ),
      /3/,
    );
    assert.deepStrictEqual(tipOf({ kind: 'row', row }, 'm', undefined), {});
  });

  test('names a bubble only where its name is cut short or it is checked out, and a detached HEAD and a bookmarked hash by the commit', () => {
    const bubble = bubbleOf('branch', 'main');
    assert.deepStrictEqual(tipOf(onBubble(bubble), 'a', undefined), {});
    assert.deepStrictEqual(boxOf(onBubble(bubble)), bubble);
    assert.strictEqual(
      words(
        tipOf(
          onBubble(bubbleOf('branch', 'a-long-name', { cut: true })),
          'a',
          undefined,
        ),
      ),
      'a-long-name',
    );
    assert.strictEqual(
      words(
        tipOf(
          onBubble(bubbleOf('branch', 'main', { checkedOut: true })),
          'a',
          undefined,
        ),
      ),
      'main, checked out',
    );
    assert.strictEqual(
      words(tipOf(onBubble(bubbleOf('head', 'HEAD')), 'abc', undefined)),
      'HEAD is detached at abc',
    );
    assert.deepStrictEqual(
      tipOf(onBubble(bubbleOf('stash', 'stash')), 'a', undefined),
      {},
    );
  });

  test('opens the menu of a ref on its bubble, of the commit on a bookmarked hash or detached HEAD, of a stash on its bubble or row, of the commit on the rest of its row, and none on the working tree or a commit not loaded', () => {
    assert.deepStrictEqual(
      menuOf(onBubble(bubbleOf('branch', 'main')), 'a', new Set()),
      { kind: 'branch', name: 'main' },
    );
    assert.deepStrictEqual(
      menuOf(onBubble(bubbleOf('hash', 'abc')), 'abc', new Set()),
      { kind: 'commit', name: 'abc' },
    );
    assert.deepStrictEqual(menuOf({ kind: 'row', row }, 'a', new Set()), {
      kind: 'commit',
      name: 'a',
    });
    assert.deepStrictEqual(menuOf({ kind: 'row', row }, 's', new Set(['s'])), {
      kind: 'stash',
      commit: 's',
    });
    assert.deepStrictEqual(
      menuOf(onBubble(bubbleOf('stash', 'stash')), 's', new Set()),
      { kind: 'stash', commit: 's' },
    );
    assert.strictEqual(
      menuOf({ kind: 'row', row }, workingTreeHash, new Set()),
      undefined,
    );
    assert.strictEqual(
      menuOf({ kind: 'row', row }, undefined, new Set()),
      undefined,
    );
  });
});
