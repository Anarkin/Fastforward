import * as assert from 'node:assert';
import { beforeAll, suite, test, vi } from 'vitest';
import {
  alignLines,
  lineSimilarity,
  pairingBudget,
  similarEnough,
  type LinePair,
  type PairingBudget,
} from '../../../../../components/diff/page/pairing';

const u = undefined;

const small = (budget: PairingBudget) =>
  alignLines(['a b'], ['c', 'a b'], budget);

function shown(removed: readonly string[], added: readonly string[]): string[] {
  return alignLines(removed, added).map(
    ([left, right]) =>
      `${left === u ? '·' : removed[left]} | ${right === u ? '·' : added[right]}`,
  );
}

function splitsOf(text: string, run: () => void): number {
  const match = vi.spyOn(String.prototype, 'match');
  try {
    run();
    return match.mock.contexts.filter((context) => String(context) === text)
      .length;
  } finally {
    match.mockRestore();
  }
}

suite('Line similarity', () => {
  test('scores lines that are the same as 1', () => {
    assert.strictEqual(lineSimilarity('const a = 1;', 'const a = 1;'), 1);
  });

  test('scores lines sharing no word as 0', () => {
    assert.strictEqual(lineSimilarity('alpha beta', 'gamma delta'), 0);
  });

  test('ignores spacing, so a reindented line is the same', () => {
    assert.strictEqual(lineSimilarity('  return x;', '        return   x;'), 1);
  });

  test('scores two blank lines as just similar enough to line up, so they never outweigh a real match, and a blank line as unlike any text', () => {
    assert.strictEqual(lineSimilarity('', '   '), similarEnough);
    assert.strictEqual(lineSimilarity('', 'x'), 0);
    assert.strictEqual(lineSimilarity('x', '  '), 0);
  });

  test('scores the share of words in common, counted from both lines', () => {
    assert.strictEqual(
      lineSimilarity('const total = a + b;', 'const sum = a + b + c;'),
      0.75,
    );
    assert.strictEqual(lineSimilarity('a b', 'a c'), 0.5);
    assert.strictEqual(lineSimilarity('a', 'a b c'), 0.5);
  });

  test('counts a repeated word only as often as both lines have it', () => {
    assert.strictEqual(lineSimilarity('a a a', 'a'), 0.5);
    assert.strictEqual(lineSimilarity('a a', 'a a'), 1);
  });

  test('scores the same either way round', () => {
    for (const [a, b] of [
      ['const total = a + b;', 'const sum = a + b + c;'],
      ['a a a', 'a'],
      ['<div className="menu">', 'className="menu"'],
    ]) {
      assert.strictEqual(lineSimilarity(a, b), lineSimilarity(b, a));
    }
  });

  test('tells words apart by case and punctuation', () => {
    assert.strictEqual(lineSimilarity('Total', 'total'), 0);
    assert.strictEqual(lineSimilarity('f(x)', 'f[x]'), 0.5);
  });

  test('takes a letter with its marks and joiners, and an emoji, as one with them, so words sharing only those score 0', () => {
    assert.strictEqual(lineSimilarity('किताब', 'कविता'), 0);
    assert.strictEqual(lineSimilarity('cafe\u0301', 'cafe'), 0);
    assert.strictEqual(lineSimilarity('می\u200cخواهم', 'می'), 0);
    assert.strictEqual(lineSimilarity('👍🏻', '👍🏽'), 0);
    assert.strictEqual(lineSimilarity('👨\u200d👩\u200d👧', '👨'), 0);
    assert.strictEqual(
      lineSimilarity(
        '🏴\u{e0067}\u{e0062}\u{e0065}\u{e006e}\u{e0067}\u{e007f}',
        '🏴\u{e0067}\u{e0062}\u{e0073}\u{e0063}\u{e0074}\u{e007f}',
      ),
      0,
    );
  });
});

suite('Aligning a change side by side', () => {
  test('aligns nothing when there is nothing', () => {
    assert.deepStrictEqual(alignLines([], []), []);
  });

  test('leaves the other side empty when lines were only removed or only added', () => {
    assert.deepStrictEqual(alignLines(['a', 'b'], []), [
      [0, u],
      [1, u],
    ]);
    assert.deepStrictEqual(alignLines([], ['a', 'b']), [
      [u, 0],
      [u, 1],
    ]);
  });

  test('puts each edited line next to what it became, in order', () => {
    assert.deepStrictEqual(
      shown(
        ['let total = 1;', 'let count = 2;'],
        ['let sum = 1;', 'let count = 3;'],
      ),
      ['let total = 1; | let sum = 1;', 'let count = 2; | let count = 3;'],
    );
  });

  test('puts unrelated replacements side by side in order', () => {
    assert.deepStrictEqual(shown(['two', 'three'], ['2']), [
      'two | 2',
      'three | ·',
    ]);
    assert.deepStrictEqual(shown(['x'], ['y', 'z']), ['x | y', '· | z']);
  });

  test('leaves lines inserted before an edited line across from nothing', () => {
    assert.deepStrictEqual(
      shown(
        ['const total = a + b;'],
        ['// new', '// lines', 'const sum = a + b + c;'],
      ),
      [
        '· | // new',
        '· | // lines',
        'const total = a + b; | const sum = a + b + c;',
      ],
    );
  });

  test('leaves lines inserted after an edited line across from nothing', () => {
    assert.deepStrictEqual(
      shown(
        ['const total = a + b;'],
        ['const sum = a + b + c;', '// new', '// lines'],
      ),
      [
        'const total = a + b; | const sum = a + b + c;',
        '· | // new',
        '· | // lines',
      ],
    );
  });

  test('leaves lines removed before an edited line across from nothing', () => {
    assert.deepStrictEqual(
      shown(['// old', '// notes', 'let total = 1;'], ['let sum = 1;']),
      ['// old | ·', '// notes | ·', 'let total = 1; | let sum = 1;'],
    );
  });

  test('lines up edited lines on both sides of an inserted one', () => {
    assert.deepStrictEqual(
      shown(
        ['let first = 1;', 'let last = 9;'],
        ['let first = 2;', 'log(first);', 'let last = 8;'],
      ),
      [
        'let first = 1; | let first = 2;',
        '· | log(first);',
        'let last = 9; | let last = 8;',
      ],
    );
  });

  test('lines up edited lines on both sides of a removed one', () => {
    assert.deepStrictEqual(
      shown(
        ['let first = 1;', 'log(first);', 'let last = 9;'],
        ['let first = 2;', 'let last = 8;'],
      ),
      [
        'let first = 1; | let first = 2;',
        'log(first); | ·',
        'let last = 9; | let last = 8;',
      ],
    );
  });

  test('puts unrelated lines between two matches side by side, rather than apart', () => {
    assert.deepStrictEqual(
      shown(
        ['let first = 1;', 'removed()', 'let last = 9;'],
        ['let first = 2;', 'added()', 'let last = 8;'],
      ),
      [
        'let first = 1; | let first = 2;',
        'removed() | added()',
        'let last = 9; | let last = 8;',
      ],
    );
  });

  test('keeps both sides in order, so only one of two swapped lines finds its match', () => {
    assert.deepStrictEqual(
      shown(['alpha one', 'beta two'], ['beta two!', 'alpha one!']),
      ['alpha one | ·', 'beta two | beta two!', '· | alpha one!'],
    );
  });

  test('picks the most similar of several candidates', () => {
    assert.deepStrictEqual(
      shown(
        ['const result = compute(a, b);'],
        ['const other = 1;', 'const result = compute(a, c);'],
      ),
      [
        '· | const other = 1;',
        'const result = compute(a, b); | const result = compute(a, c);',
      ],
    );
  });

  test('prefers the pairing that matches more lines over one strong match', () => {
    assert.deepStrictEqual(
      alignLines(['a b c d', 'e f g h'], ['e f g h', 'a b c x', 'e f g x']),
      [
        [u, 0],
        [0, 1],
        [1, 2],
      ],
    );
  });

  test('pairs blank lines with blank lines when nothing better competes, never with text', () => {
    assert.deepStrictEqual(shown(['', 'x()'], ['', 'y()']), [
      ' | ',
      'x() | y()',
    ]);
    assert.deepStrictEqual(shown(['', 'let a = 1;'], ['let a = 2;', '']), [
      ' | ·',
      'let a = 1; | let a = 2;',
      '· | ',
    ]);
  });

  test('matches lines at the threshold, and leaves lines just below it to the order', () => {
    assert.strictEqual(lineSimilarity('a b', 'a c'), similarEnough);
    assert.deepStrictEqual(shown(['a b'], ['x', 'a c']), [
      '· | x',
      'a b | a c',
    ]);
    assert.ok(lineSimilarity('a b c', 'a x y') < similarEnough);
    assert.deepStrictEqual(shown(['a b c'], ['x', 'a x y']), [
      'a b c | x',
      '· | a x y',
    ]);
  });

  test('handles a moved line whose words now sit apart, matching the line sharing the most', () => {
    assert.deepStrictEqual(
      shown(
        ['  <div className="menu" role="menu">'],
        ['  <div', '    className="menu"', '    role="menu"'],
      ),
      [
        '· |   <div',
        '  <div className="menu" role="menu"> |     className="menu"',
        '· |     role="menu"',
      ],
    );
  });

  test('falls back to the plain order for a block of over 40000 removed by added lines, as pairing compares every removed line with every added one', () => {
    const removed = Array.from({ length: 200 }, (_, i) => `line ${i}`);
    const added = ['inserted', ...removed];
    const aligned = alignLines(removed, added);
    assert.deepStrictEqual(aligned[0], [0, 0]);
    assert.deepStrictEqual(aligned.at(-1), [u, 200]);
    assert.strictEqual(aligned.length, 201);
  });

  test('lines up a block of up to 1 million words and punctuation marks compared, each counting once for every line on the other side, falling back to the plain order past them, as pairing compares every removed line with every added one', () => {
    const long = `${'x;'.repeat(166_666)}x`;
    assert.deepStrictEqual(alignLines([long], ['other', long]), [
      [u, 0],
      [0, 1],
    ]);
    assert.deepStrictEqual(alignLines([long], ['other one', long]), [
      [0, 0],
      [u, 1],
    ]);
  });

  test('falls back to the plain order before splitting into words a line with too many of them to compare', () => {
    const long = 'x '.repeat(3_000_000);
    const added = Array.from({ length: 100 }, (_, i) => `line ${i}`);
    let aligned: ReturnType<typeof alignLines> = [];
    assert.strictEqual(
      splitsOf(long, () => {
        aligned = alignLines([long], added);
      }),
      0,
    );
    assert.deepStrictEqual(aligned[0], [0, 0]);
    assert.strictEqual(aligned.length, 100);
  });

  test('lines up the blocks of a diff by their words up to 4 million words compared in all, pairing the block that passes them and every one after it in order, as side by side pairs every block before the diff is drawn', () => {
    const long = `${'x;'.repeat(166_666)}x`;
    const big = (budget: PairingBudget) =>
      alignLines([long], ['other', long], budget);
    const paired = [
      [u, 0],
      [0, 1],
    ];
    const inOrder = [
      [0, 0],
      [u, 1],
    ];
    const filled = pairingBudget();
    for (let blocks = 0; blocks < 4; blocks++) {
      assert.deepStrictEqual(big(filled), paired);
    }
    assert.strictEqual(filled.words, 0);
    assert.deepStrictEqual(small(filled), inOrder);
    const passed = pairingBudget();
    for (let blocks = 0; blocks < 3; blocks++) {
      big(passed);
    }
    assert.deepStrictEqual(small(passed), paired);
    assert.deepStrictEqual(big(passed), inOrder);
    assert.deepStrictEqual(small(passed), inOrder);
  });

  test('lines up a block of 40000 removed by added lines, even with insertions', () => {
    const removed = Array.from({ length: 200 }, (_, i) => `value ${i} = ${i};`);
    const added = [
      'inserted();',
      ...removed.slice(0, 199).map((line) => line.replace(';', ' ;')),
    ];
    const aligned = alignLines(removed, added);
    assert.deepStrictEqual(aligned[0], [u, 0]);
    assert.deepStrictEqual(aligned[1], [0, 1]);
    assert.deepStrictEqual(aligned.at(-2), [198, 199]);
    assert.deepStrictEqual(aligned.at(-1), [199, u]);
  });
});

function random(seed: number): () => number {
  let state = seed;
  return () => {
    state = (state * 1103515245 + 12345) % 2147483648;
    return state / 2147483648;
  };
}

function block(next: () => number, length: number): string[] {
  const words = ['a', 'b', 'c', 'd', 'e', 'f', '(', ')', ';', '='];
  return Array.from({ length }, () =>
    Array.from(
      { length: Math.floor(next() * 6) },
      () => words[Math.floor(next() * words.length)],
    ).join(' '),
  );
}

function score(
  removed: readonly string[],
  added: readonly string[],
  aligned: readonly LinePair[],
): number {
  return aligned.reduce((sum, [left, right]) => {
    if (left === u || right === u) {
      return sum;
    }
    const similarity = lineSimilarity(removed[left], added[right]);
    return similarity >= similarEnough ? sum + similarity : sum;
  }, 0);
}

suite('Aligning random changes', () => {
  let cases: {
    removed: string[];
    added: string[];
    aligned: LinePair[];
  }[] = [];

  beforeAll(() => {
    const next = random(20261001);
    cases = Array.from({ length: 500 }, () => {
      const removed = block(next, Math.floor(next() * 8));
      const added = block(next, Math.floor(next() * 8));
      return { removed, added, aligned: alignLines(removed, added) };
    });
  });

  test('shows every removed and every added line exactly once, each side in its order', () => {
    for (const { removed, added, aligned } of cases) {
      const left = aligned.flatMap(([index]) => (index === u ? [] : [index]));
      const right = aligned.flatMap(([, index]) =>
        index === u ? [] : [index],
      );
      assert.deepStrictEqual(
        left,
        removed.map((_, index) => index),
      );
      assert.deepStrictEqual(
        right,
        added.map((_, index) => index),
      );
    }
  });

  test('never shows a row with nothing on either side', () => {
    for (const { aligned } of cases) {
      assert.ok(aligned.every(([left, right]) => left !== u || right !== u));
    }
  });

  test('never takes more rows than both sides together, nor fewer than the longer one', () => {
    for (const { removed, added, aligned } of cases) {
      assert.ok(aligned.length <= removed.length + added.length);
      assert.ok(aligned.length >= Math.max(removed.length, added.length));
    }
  });

  test('matches at least as well as putting the lines side by side in order', () => {
    for (const { removed, added, aligned } of cases) {
      const ordered = Array.from(
        { length: Math.max(removed.length, added.length) },
        (_, index): LinePair => [
          index < removed.length ? index : u,
          index < added.length ? index : u,
        ],
      );
      assert.ok(
        score(removed, added, aligned) >= score(removed, added, ordered) - 1e-9,
      );
    }
  });

  test('aligns a block against itself line for line', () => {
    for (const { removed } of cases) {
      assert.deepStrictEqual(
        alignLines(removed, removed),
        removed.map((_, index): LinePair => [index, index]),
      );
    }
  });
});
