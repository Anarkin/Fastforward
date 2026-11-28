import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { bubbleAct } from '../../../../../tools/git/page/bubbleActs';
import type { Hit } from '../../../../../tools/git/page/commitHits';
import type { ActionKey } from '../../../../../tools/git/page/bubbleLooks';

const pressed = (
  kind: string,
  key: ActionKey,
  {
    checkedOut = false,
    running = [],
  }: { checkedOut?: boolean; running?: readonly ActionKey[] } = {},
): Extract<Hit, { kind: 'action' }> => ({
  kind: 'action',
  row: {
    index: 0,
    top: 0,
    height: 20,
    subjectLeft: 0,
    subjectWidth: 0,
    bubbles: [],
    merge: undefined,
  },
  bubble: {
    left: 0,
    top: 0,
    width: 60,
    height: 16,
    bubble: {
      look: { kind, text: 'topic', actions: [] },
      checkedOut,
      running,
    },
    cut: false,
    actions: [],
  },
  action: { key, left: 0, top: 0, width: 18, height: 16 },
});

suite('Buttons of the bubbles of the commits', () => {
  test('pulls on the pull arrow and pushes on the push arrow of a branch, the one checked out by Pull and Push, another by its name, a tag pushed by its name, and nothing while that button runs', () => {
    assert.deepStrictEqual(
      [
        pressed('branch', 'pull'),
        pressed('branch', 'push'),
        pressed('branch', 'pull', { checkedOut: true }),
        pressed('branch', 'push', { checkedOut: true }),
        pressed('tag', 'push'),
        pressed('branch', 'pull', { running: ['pull'] }),
      ].map(bubbleAct),
      [
        { kind: 'pullBranch', name: 'topic' },
        { kind: 'pushBranch', name: 'topic' },
        { kind: 'pull' },
        { kind: 'push' },
        { kind: 'pushTag', name: 'topic' },
        undefined,
      ],
    );
  });
});
