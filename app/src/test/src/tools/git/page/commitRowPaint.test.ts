import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { RunAtlas } from '../../../../../components/cells/page/runAtlas';
import type { GraphRow } from '../../../../../tools/git/shared/protocol';
import type { Looks } from '../../../../../tools/git/page/commitListLooks';
import type { RowLook } from '../../../../../tools/git/page/commitLooks';
import {
  recordOf,
  sameSign,
} from '../../../../../tools/git/page/commitRecords';
import {
  commitRowSign,
  recordCommitRow,
} from '../../../../../tools/git/page/commitRowPaint';

const stubLooks: Looks = {
  ground: [0, 0, 0, 1],
  hover: [0, 0, 0, 0],
  selected: [0, 0, 0, 1],
  focus: [0, 0, 0, 1],
  bar: [0, 0, 0, 1],
  barRadius: 2,
  rowRadius: 4,
  baseline: 14,
  ink: 'rgb(255, 255, 255)',
  muted: 'rgb(180, 180, 180)',
  markInk: 'rgb(0, 0, 0)',
  markGround: [1, 1, 0, 1],
  markTop: 2,
  textScale: 1,
  markHeight: 14,
  mutedWorkingTree: 'rgb(180, 180, 180)',
  emptyWorkingTree: 'rgb(120, 120, 120)',
  family: 'sans-serif',
  size: 13,
  dateFamily: 'monospace',
  dateSize: 12,
  dateSpacing: 0.5,
  weight: '400',
  bold: '600',
  lanes: [[1, 1, 1, 1]],
};

function stubRuns(
  charWidth: number,
): Pick<RunAtlas, 'size' | 'measure' | 'tile' | 'painted'> {
  return {
    size: 2048,
    measure: (text, _font, spacing) =>
      text.length === 0
        ? 0
        : text.length * charWidth +
          Math.max(0, text.length - 1) * (spacing ?? 0),
    tile: (text) => ({
      u: 0,
      v: 0,
      width: Math.ceil(text.length * charWidth),
      height: 18,
    }),
    painted: () => undefined,
  };
}

const sampleCommitLook: RowLook = {
  kind: 'commit',
  subject: 'Merge feature branch into main',
  author: 'Ada Lovelace',
  date: '2026-12-17 21:00:00',
  checkedOut: false,
  selected: false,
  compareFrom: false,
  bubbles: [],
  lines: undefined,
};

suite('Commit row painting and cache sign', () => {
  test('invalidates commit row cache when a merge commit moves to a different lane', () => {
    const place = { top: 40, height: 40 };
    const lane0: GraphRow = {
      lane: 0,
      color: 0,
      lines: [],
      merge: 'collapsed',
      hidden: 3,
    };
    const lane1: GraphRow = {
      ...lane0,
      lane: 1,
    };
    const plain0: GraphRow = { lane: 0, color: 0, lines: [] };
    const plain1: GraphRow = { lane: 1, color: 0, lines: [] };

    const mergeSign0 = commitRowSign(place, sampleCommitLook, 80, lane0, false);
    const mergeSign1 = commitRowSign(place, sampleCommitLook, 80, lane1, false);
    assert.strictEqual(sameSign(mergeSign0, mergeSign1), false);

    const plainSign0 = commitRowSign(
      place,
      sampleCommitLook,
      80,
      plain0,
      false,
    );
    const plainSign1 = commitRowSign(
      place,
      sampleCommitLook,
      80,
      plain1,
      false,
    );
    assert.strictEqual(sameSign(plainSign0, plainSign1), true);
  });

  test('fits and clamps commit date to room so narrow columns never paint dates over graph lanes', () => {
    const indent = 158;
    const width = 261;
    const record = recordOf([]);
    recordCommitRow(
      {
        runs: stubRuns(8),
        looks: stubLooks,
        bubbleLooks: undefined,
        width,
        pixelWidth: width,
        line: 20,
        scale: 1,
        tileHeight: 20,
        fontScale: 1,
        hairline: 1,
        now: 0,
      },
      record,
      {
        index: 0,
        place: { top: 0, height: 40 },
        look: sampleCommitLook,
        indent,
        graphRow: { lane: 0, color: 0, lines: [] },
        hovered: false,
      },
    );

    assert.ok(record.texts.length >= 2);
    for (const drawn of record.texts) {
      assert.ok(
        drawn.x >= indent,
        `expected text "${drawn.text}" at x=${drawn.x} to stay right of indent=${indent}`,
      );
    }
    const dateDrawn = record.texts.find((each) => each.y === 20);
    assert.ok(dateDrawn !== undefined);
    assert.ok(dateDrawn.text.endsWith('…'));
  });
});
