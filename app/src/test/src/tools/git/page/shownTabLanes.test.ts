import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  emptyTabView,
  reduceTabView,
} from '../../../../../tools/git/page/shownTab';
import { commitInfo } from '../../../../helpers/gitValues';

const shown = (generation: number) =>
  reduceTabView(emptyTabView, {
    type: 'commits',
    generation,
    total: 1,
    decorations: [],
    crowded: [],
    start: 0,
    commits: [commitInfo('a')],
    graph: [],
    workingTreeGraph: { lane: 0, color: 0, lines: [] },
    selectedIndex: 0,
    scrollTarget: { index: 0 },
  });

suite('Crowded lanes of a history shown', () => {
  test('takes the crowded lanes walked for the history it shows, and none walked for one it no longer shows', () => {
    const later = reduceTabView(shown(2), {
      type: 'crowdedLanes',
      generation: 1,
      crowded: [{ position: 0, hash: 'a', lanes: 9 }],
    });
    assert.strictEqual(later.history?.crowdedLanesAt(0), 0);
    const now = reduceTabView(later, {
      type: 'crowdedLanes',
      generation: 2,
      crowded: [{ position: 0, hash: 'a', lanes: 9 }],
    });
    assert.strictEqual(now.history?.crowdedLanesAt(0), 9);
  });
});
