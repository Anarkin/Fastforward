import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  colorerOf,
  type SyntaxPort,
} from '../../../../../components/syntax/page/colorer';
import type {
  FromSyntax,
  ToSyntax,
} from '../../../../../components/syntax/page/serving';
import type { LineRanges } from '../../../../../components/syntax/page/engine';
import { screenOf } from '../../../../../tools/canvas/page/boardScreen';
import { NodeColors } from '../../../../../tools/canvas/page/nodeColors';

const heading: LineRanges = [
  [
    { start: 0, end: 1, kind: 'comment' },
    { start: 2, end: 7, kind: 'keyword' },
  ],
  [{ start: 0, end: 4, kind: 'string' }],
];

function colored() {
  const asked: string[] = [];
  const pending = new Map<
    string,
    {
      readonly resolve: (lines: LineRanges | undefined) => void;
      readonly reject: (error: unknown) => void;
    }
  >();
  let arrivals = 0;
  const colors = new NodeColors(
    () => {
      arrivals++;
    },
    (language, text) => {
      const key = `${language}: ${text}`;
      asked.push(key);
      return new Promise((resolve, reject) =>
        pending.set(key, { resolve, reject }),
      );
    },
  );
  const answer = async (
    text: string,
    lines: LineRanges | undefined,
    language = 'markdown',
  ) => {
    pending.get(`${language}: ${text}`)?.resolve(lines);
    await Promise.resolve();
  };
  const fail = async (
    text: string,
    error: unknown = new Error('boom'),
    language = 'markdown',
  ) => {
    pending.get(`${language}: ${text}`)?.reject(error);
    await Promise.resolve();
  };
  return { colors, asked, answer, fail, arrivals: () => arrivals };
}

suite('Colors of the text of a canvas', () => {
  test('colors the text of a node as Markdown once, asking the colorer for a text only once however often it is drawn, and draws it again once the colors arrive', async () => {
    const { colors, asked, answer, arrivals } = colored();
    assert.strictEqual(
      colors.of('a', '# Title\n**ok**', 'markdown'),
      undefined,
    );
    assert.strictEqual(
      colors.of('a', '# Title\n**ok**', 'markdown'),
      undefined,
    );
    await answer('# Title\n**ok**', heading);
    assert.deepStrictEqual(
      [asked, arrivals(), colors.of('a', '# Title\n**ok**', 'markdown')],
      [['markdown: # Title\n**ok**'], 1, heading],
    );
    assert.strictEqual(colors.of('a', '# Title\n**ok**', 'python'), undefined);
    assert.deepStrictEqual(asked, [
      'markdown: # Title\n**ok**',
      'python: # Title\n**ok**',
    ]);
  });

  test('keeps and adjusts the colors of the edited line and surrounding lines while the colors of its text typed anew are on their way, so typing does not blink a colored line white', async () => {
    const { colors, answer } = colored();
    colors.of('a', '# Title\n**ok**', 'markdown');
    await answer('# Title\n**ok**', heading);
    colors.of('a', '# Title\n**ok**', 'markdown');
    assert.deepStrictEqual(colors.of('a', '# Title\n**ok** more', 'markdown'), [
      heading[0],
      [{ start: 0, end: 4, kind: 'string' }],
    ]);
    assert.deepStrictEqual(colors.of('a', '# Title\nxx**ok**', 'markdown'), [
      heading[0],
      [{ start: 2, end: 6, kind: 'string' }],
    ]);
    assert.deepStrictEqual(colors.of('a', '# Title\n**ook**', 'markdown'), [
      heading[0],
      [{ start: 0, end: 5, kind: 'string' }],
    ]);
    assert.deepStrictEqual(colors.of('a', '# Title\n**okay**', 'markdown'), [
      heading[0],
      [{ start: 0, end: 4, kind: 'string' }],
    ]);
    assert.deepStrictEqual(colors.of('a', '# Title\n**o**', 'markdown'), [
      heading[0],
      [{ start: 0, end: 3, kind: 'string' }],
    ]);
    assert.deepStrictEqual(colors.of('a', '# Title\n**', 'markdown'), [
      heading[0],
      [{ start: 0, end: 2, kind: 'string' }],
    ]);
    assert.deepStrictEqual(colors.of('a', '# Title\n', 'markdown'), [
      heading[0],
      [],
    ]);
  });

  test('keeps ranges aligned when text before, inside, or overlapping a token is edited or replaced, without splitting surrogate pairs', async () => {
    const { colors, answer } = colored();
    const link = '- "[`artstyle.md`](artstyle.md)" what';
    const linkRanges: LineRanges = [
      [
        { start: 0, end: 1, kind: 'keyword' },
        { start: 3, end: 4, kind: 'keyword' },
        { start: 4, end: 17, kind: 'string' },
        { start: 17, end: 19, kind: 'keyword' },
        { start: 30, end: 31, kind: 'keyword' },
      ],
    ];
    colors.of('a', link, 'markdown');
    await answer(link, linkRanges);
    assert.deepStrictEqual(
      colors.of('a', `${link} should`, 'markdown'),
      linkRanges,
    );
    assert.deepStrictEqual(
      colors.of(
        'a',
        '- "prefix [`artstyle.md`](artstyle.md)" what',
        'markdown',
      ),
      [
        [
          { start: 0, end: 1, kind: 'keyword' },
          { start: 10, end: 11, kind: 'keyword' },
          { start: 11, end: 24, kind: 'string' },
          { start: 24, end: 26, kind: 'keyword' },
          { start: 37, end: 38, kind: 'keyword' },
        ],
      ],
    );
    assert.deepStrictEqual(
      colors.of('a', '- "[`artstyles.md`](artstyle.md)" what', 'markdown'),
      [
        [
          { start: 0, end: 1, kind: 'keyword' },
          { start: 3, end: 4, kind: 'keyword' },
          { start: 4, end: 18, kind: 'string' },
          { start: 18, end: 20, kind: 'keyword' },
          { start: 31, end: 32, kind: 'keyword' },
        ],
      ],
    );
    assert.deepStrictEqual(
      colors.of('a', '- "[`artXYZ](artstyle.md)" what', 'markdown'),
      [
        [
          { start: 0, end: 1, kind: 'keyword' },
          { start: 3, end: 4, kind: 'keyword' },
          { start: 4, end: 8, kind: 'string' },
          { start: 11, end: 13, kind: 'keyword' },
          { start: 24, end: 25, kind: 'keyword' },
        ],
      ],
    );

    const emoji = '`a😀` tail';
    const emojiRanges: LineRanges = [[{ start: 0, end: 5, kind: 'string' }]];
    colors.of('b', emoji, 'markdown');
    await answer(emoji, emojiRanges);
    assert.deepStrictEqual(colors.of('b', '`a😁` tail', 'markdown'), [
      [{ start: 0, end: 5, kind: 'string' }],
    ]);

    const boundaryEmoji = 'a😀 tail';
    const boundaryRanges: LineRanges = [[{ start: 0, end: 3, kind: 'string' }]];
    colors.of('c', boundaryEmoji, 'markdown');
    await answer(boundaryEmoji, boundaryRanges);
    assert.deepStrictEqual(colors.of('c', 'a😁 tail', 'markdown'), [
      [{ start: 0, end: 1, kind: 'string' }],
    ]);

    const suffixEmoji = 'tail 😀b';
    const suffixRanges: LineRanges = [[{ start: 5, end: 8, kind: 'string' }]];
    colors.of('d', suffixEmoji, 'markdown');
    await answer(suffixEmoji, suffixRanges);
    assert.deepStrictEqual(colors.of('d', 'tail \uD83E\uDE00b', 'markdown'), [
      [{ start: 7, end: 8, kind: 'string' }],
    ]);
  });

  test('keeps colors across line splits, line joins, and inserted or deleted lines without blinking lines below the edit', async () => {
    const { colors, answer } = colored();
    const initial = '# Head\n- `foo` `bar`\n# Tail';
    const initialRanges: LineRanges = [
      [{ start: 0, end: 6, kind: 'keyword' }],
      [
        { start: 0, end: 1, kind: 'keyword' },
        { start: 2, end: 7, kind: 'string' },
        { start: 8, end: 13, kind: 'string' },
      ],
      [{ start: 0, end: 6, kind: 'keyword' }],
    ];
    colors.of('a', initial, 'markdown');
    await answer(initial, initialRanges);

    assert.deepStrictEqual(
      colors.of('a', '# Head\n\n- `foo` `bar`\n# Tail', 'markdown'),
      [initialRanges[0], [], initialRanges[1], initialRanges[2]],
    );
    assert.deepStrictEqual(
      colors.of('a', '# Head\n- `foo` \n`bar`\n# Tail', 'markdown'),
      [
        initialRanges[0],
        [
          { start: 0, end: 1, kind: 'keyword' },
          { start: 2, end: 7, kind: 'string' },
        ],
        [{ start: 0, end: 5, kind: 'string' }],
        initialRanges[2],
      ],
    );
    assert.deepStrictEqual(colors.of('a', '# Head\n# Tail', 'markdown'), [
      initialRanges[0],
      initialRanges[2],
    ]);
    assert.deepStrictEqual(
      colors.of('a', '# Head- `foo` `bar`\n# Tail', 'markdown'),
      [
        [
          { start: 0, end: 6, kind: 'keyword' },
          { start: 6, end: 7, kind: 'keyword' },
          { start: 8, end: 13, kind: 'string' },
          { start: 14, end: 19, kind: 'string' },
        ],
        initialRanges[2],
      ],
    );
    assert.deepStrictEqual(
      colors.of('a', '# Head!\n- `foo` `bar`\n# Tail!', 'markdown'),
      [initialRanges[0], initialRanges[1], initialRanges[2]],
    );
    assert.deepStrictEqual(
      colors.of('a', '# Head start\nfirst\nsecond\nend # Tail', 'markdown'),
      [
        [{ start: 0, end: 6, kind: 'keyword' }],
        [],
        [],
        [{ start: 4, end: 10, kind: 'keyword' }],
      ],
    );

    const crlf = '# Head\r\n- `foo`\r\n';
    const crlfRanges: LineRanges = [
      [{ start: 0, end: 6, kind: 'keyword' }],
      [
        { start: 0, end: 1, kind: 'keyword' },
        { start: 2, end: 7, kind: 'string' },
      ],
      [],
    ];
    colors.of('crlf', crlf, 'markdown');
    await answer(crlf, crlfRanges);
    assert.deepStrictEqual(
      colors.of('crlf', '# Head\r\n- `foo` more\r\n', 'markdown'),
      crlfRanges,
    );
  });

  test('drops kept colors across an A to B to A language switch, updates every node sharing a request, and recovers from undefined or rejected colorer results', async () => {
    const { colors, asked, answer, fail, arrivals } = colored();
    colors.of('f', 'const a = 1;', 'typescript');
    await answer(
      'const a = 1;',
      [[{ start: 0, end: 5, kind: 'keyword' }]],
      'typescript',
    );
    colors.of('f', 'x = 1', 'python');
    assert.strictEqual(colors.of('f', 'const b = 2;', 'typescript'), undefined);

    colors.of('g', 'let a = 1;', 'typescript');
    colors.of('g', 'x = 1', 'python');
    colors.of('g', 'let b = 2;', 'typescript');
    await answer(
      'let a = 1;',
      [[{ start: 0, end: 3, kind: 'keyword' }]],
      'typescript',
    );
    assert.strictEqual(colors.of('g', 'let c = 3;', 'typescript'), undefined);

    colors.of('one', '# Shared', 'markdown');
    colors.of('two', '# Shared', 'markdown');
    await answer('# Shared', [[{ start: 0, end: 8, kind: 'keyword' }]]);
    assert.deepStrictEqual(colors.of('one', '# Shared!', 'markdown'), [
      [{ start: 0, end: 8, kind: 'keyword' }],
    ]);
    assert.deepStrictEqual(colors.of('two', '# Shared?', 'markdown'), [
      [{ start: 0, end: 8, kind: 'keyword' }],
    ]);

    const arrivalsBefore = arrivals();
    colors.of('one', '# Shared!!', 'markdown');
    await answer('# Shared!!', undefined);
    assert.strictEqual(arrivals(), arrivalsBefore);
    assert.deepStrictEqual(colors.of('one', '# Shared!!', 'markdown'), [
      [{ start: 0, end: 8, kind: 'keyword' }],
    ]);

    colors.of('one', '# Fail', 'markdown');
    await fail('# Fail');
    colors.of('one', '# Fail', 'markdown');
    assert.strictEqual(
      asked.filter((entry) => entry === 'markdown: # Fail').length,
      2,
    );
  });

  test('updates a node with newly arrived colors even when typing has already moved ahead, while ignoring stale out-of-order arrivals and other languages', async () => {
    const { colors, answer } = colored();
    colors.of('a', 'plain', 'markdown');
    await answer('plain', [[]]);

    colors.of('a', '`code`', 'markdown');
    colors.of('a', '`code` more', 'markdown');
    await answer('`code`', [[{ start: 0, end: 6, kind: 'string' }]]);
    assert.deepStrictEqual(colors.of('a', '`code` more', 'markdown'), [
      [{ start: 0, end: 6, kind: 'string' }],
    ]);

    colors.of('a', '`code` more!', 'markdown');
    await answer('`code` more!', [
      [
        { start: 0, end: 6, kind: 'string' },
        { start: 11, end: 12, kind: 'keyword' },
      ],
    ]);
    await answer('`code` more', [[{ start: 0, end: 6, kind: 'string' }]]);
    assert.deepStrictEqual(colors.of('a', '`code` more!!', 'markdown'), [
      [
        { start: 0, end: 6, kind: 'string' },
        { start: 11, end: 12, kind: 'keyword' },
      ],
    ]);

    colors.of('a', '`code` more!!', 'python');
    await answer('`code` more!!', [[{ start: 0, end: 6, kind: 'string' }]]);
    assert.strictEqual(colors.of('a', 'other', 'python'), undefined);
  });

  test('keeps recently used colors cached when long typing exceeds the cache limit', async () => {
    const { colors, asked, answer } = colored();
    colors.of('steady', '# Keep', 'markdown');
    await answer('# Keep', [[{ start: 0, end: 6, kind: 'keyword' }]]);
    for (let at = 0; at < 520; at++) {
      const text = `typed ${String(at)}`;
      colors.of('typing', text, 'markdown');
      await answer(text, [[]]);
      colors.of('steady', '# Keep', 'markdown');
    }
    assert.strictEqual(
      asked.filter((entry) => entry === 'markdown: # Keep').length,
      1,
    );
  });

  test('gives the lines of a text node the pieces of their colors, a line at a time, and no colors to a node it has none for', () => {
    const node = {
      id: 'a',
      type: 'text' as const,
      x: 0,
      y: 0,
      width: 20 * 7,
      height: 4 * 18,
      text: '# Title\n**ok**',
    };
    const screen = screenOf({
      board: { nodes: [node], edges: [] },
      unit: { width: 7, height: 18 },
      view: { column: 0, row: 0, columns: 24, rows: 6 },
      widths: { char: 1, of: () => 1 },
      colorsOf: (id, text, language) =>
        id === 'a' && text === node.text && language === 'markdown'
          ? heading
          : undefined,
    });
    const [block] = screen.texts;
    assert.deepStrictEqual(
      block?.rows.map((row) => block.segmentsOf?.(row.row)),
      [
        [
          { text: '#', kind: 'comment' },
          { text: ' ' },
          { text: 'Title', kind: 'keyword' },
        ],
        [{ text: '**ok', kind: 'string' }, { text: '**' }],
      ],
    );
  });

  test('aborts in-flight color requests, stops worker jobs, ignores late arrivals, and refuses new work after dispose', async () => {
    const signals: (AbortSignal | undefined)[] = [];
    const pending: {
      readonly resolve: (lines: LineRanges | undefined) => void;
    }[] = [];
    let arrivals = 0;
    const colors = new NodeColors(
      () => {
        arrivals += 1;
      },
      (_language, _text, signal) => {
        signals.push(signal);
        return new Promise((resolve) => {
          pending.push({ resolve });
        });
      },
    );

    assert.strictEqual(colors.of('a', '# Pending', 'markdown'), undefined);
    assert.strictEqual(signals.length, 1);
    assert.strictEqual(signals[0]?.aborted, false);

    colors.dispose();
    colors.dispose();
    assert.strictEqual(signals[0]?.aborted, true);

    pending[0]?.resolve(heading);
    await Promise.resolve();
    assert.strictEqual(arrivals, 0);

    assert.strictEqual(colors.of('a', '# Pending', 'markdown'), undefined);
    assert.strictEqual(colors.of('b', '# After', 'markdown'), undefined);
    assert.strictEqual(signals.length, 1);

    const posted: ToSyntax[] = [];
    const port: SyntaxPort = {
      post: (message) => posted.push(message),
      listen: (_received: (message: FromSyntax) => void) => {},
    };
    const colorer = colorerOf(port);
    let workerArrivals = 0;
    const wired = new NodeColors(
      () => {
        workerArrivals += 1;
      },
      (language, text, signal) => colorer.code(language, text, signal),
    );
    wired.of('w', 'const x = 1;', 'typescript');
    assert.strictEqual(posted.length, 1);
    assert.strictEqual(posted[0]?.type, 'code');

    wired.dispose();
    await Promise.resolve();
    assert.strictEqual(workerArrivals, 0);
    assert.strictEqual(posted.length, 2);
    assert.deepStrictEqual(posted[1], { type: 'stop', job: 1 });
  });

  test('keeps the colors of more texts than it remembers without asking for them over and over, as each draw dropped what the next one asked for', async () => {
    let asked = 0;
    const colors = new NodeColors(
      () => undefined,
      () => {
        asked += 1;
        return Promise.resolve(heading);
      },
    );
    const draw = () =>
      Array.from({ length: 600 }, (_, at) =>
        colors.of(`node ${at}`, `# Text ${at}`, 'markdown'),
      );
    draw();
    await new Promise((resolve) => setTimeout(resolve, 0));
    for (let time = 0; time < 3; time++) {
      assert.ok(draw().every((lines) => lines === heading));
      await new Promise((resolve) => setTimeout(resolve, 0));
    }
    assert.strictEqual(asked, 600);
    colors.dispose();
  });
});
