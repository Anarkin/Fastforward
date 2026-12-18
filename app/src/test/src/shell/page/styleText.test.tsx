import * as assert from 'node:assert';
import { createElement } from 'react';
import { suite, test } from 'vitest';
import { cascaded, matchingRules, resolved } from '../../../helpers/cascade';
import { diffView } from '../../../helpers/styleMarkup';
import { defaultSettings } from '../../../helpers/fixtures';
import { compact, css, looks, noop } from './stylesheetFixtures';
import { TerminalTool } from '../../../../tools/terminal/page/tool';
import { CellGridProbe } from '../../../../shell/page/cellGridProbe';
import {
  allWithClass,
  descendants,
  rendered,
  withClass,
  type MarkupElement,
} from '../../../helpers/markup';
import { DiffViewShown } from '../../../helpers/styleDiffFixtures';

const verticalMargins = (element: MarkupElement) =>
  matchingRules(element).reduce<{ top?: string; bottom?: string }>(
    (margins, { declarations }) => {
      const [top, , bottom = top] =
        declarations.get('margin')?.split(' ') ?? [];
      return {
        top: declarations.get('margin-top') ?? top ?? margins.top,
        bottom: declarations.get('margin-bottom') ?? bottom ?? margins.bottom,
      };
    },
    {},
  );

const tagged = (root: MarkupElement, tag: string) =>
  descendants(root).filter((element) => element.tag === tag);

const colorOf = (box: string, part: string) =>
  cascaded(
    withClass(
      rendered(
        <div className={box}>
          <span className="path-piece">
            <span className={part}>x</span>/
          </span>
        </div>,
      ),
      ...part.split(' '),
    ),
    'color',
  );

const layoutOf = (root: MarkupElement, classes: readonly string[][]) =>
  classes.map((names) => {
    const element = withClass(root, ...names);
    return [
      'flex',
      'margin',
      'padding',
      'inset',
      'height',
      'border',
      'border-bottom',
      '--column-line',
      '--path-row-height',
    ].map((property) => compact(cascaded(element, property)));
  });

const pathSpacing = (box: string) =>
  compact(
    cascaded(
      withClass(
        rendered(
          <div className={box}>
            <span className="column-name path-title">
              <span className="path-text">x</span>
            </span>
          </div>,
        ),
        'path-title',
      ),
      'letter-spacing',
    ),
  );

const monospaceRules = () =>
  [...css.matchAll(/([^{}]+)\{([^{}]*)\}/g)].flatMap(
    ([, selector = '', body = '']) => {
      const declared = (property: string) =>
        new RegExp(`(?:^|;)\\s*${property}:\\s*([^;]*)`)
          .exec(body)?.[1]
          ?.trim();
      const family = declared('font-family');
      const size = declared('font-size');
      return family?.includes('--monospace-font-family') === true ||
        size?.includes('--monospace-font-size') === true
        ? [
            {
              selector: selector.trim().replaceAll(/\s+/g, ' '),
              drawn: [family, size, compact(declared('letter-spacing'))],
            },
          ]
        : [];
    },
  );

const isScaledHeadingCode = (
  selector: string,
  drawn: readonly (string | undefined)[],
) =>
  selector
    .split(',')
    .every((part) =>
      /^\.markdown h[1-6] (?:code|kbd|samp|tt)$/.test(part.trim()),
    ) &&
  drawn[0] === undefined &&
  drawn[1] === 'calc(var(--monospace-font-size) * var(--heading-scale))' &&
  drawn[2] === 'normal';

suite('Style', () => {
  test('draws every text of the page set in the monospace font, as code, hashes and the fields that search code, at its size and spaced on the grid of the text, as the text drawn as cells is, so it looks alike in every tool, as a rule that set the font alone left a path in the diff wider than in the editor', () => {
    const rules = monospaceRules();
    assert.ok(rules.length >= 10, String(rules.length));
    assert.deepStrictEqual(
      rules.filter(
        ({ selector, drawn }) =>
          !isScaledHeadingCode(selector, drawn) &&
          (drawn[0] !== 'var(--monospace-font-family)' ||
            drawn[1] !== 'var(--monospace-font-size)' ||
            !/^calc\(var\(--(?:text|diff|commander)-advance\) - 1ch\)$/.test(
              drawn[2] ?? '',
            )),
      ),
      [],
    );
  });

  test('draws each part of a path and the separator after it in the color of the text, whatever color the box around it has, so a path looks alike everywhere, a file of a color group in its color and a hidden part dimmed in its own', () => {
    const boxes = [
      'open-with-folders',
      'transfer-current',
      'name-value',
      'menu-item',
      'file-header',
      'row tree-row file',
      'commander-tile-name',
    ];
    assert.deepStrictEqual(
      boxes.map((box) => [
        colorOf(box, 'path-piece'),
        colorOf(box, 'path-part'),
        colorOf(box, 'path-part colored'),
        colorOf(box, 'path-part hidden'),
      ]),
      boxes.map(() => [
        'var(--color-foreground)',
        'var(--color-foreground)',
        'var(--file-color)',
        'color-mix( in srgb, var(--file-color, var(--color-foreground)) var(--color-hidden-file), transparent )',
      ]),
    );
  });

  test('colors the box of a path cut short as its last part is colored, so the ellipsis that cuts it is in the color of the name it cuts, in the rows of a tree and the headers of a diff alike, leaving it a box of text that the ellipsis cuts, as a class the commander had already made it a flex box that cut nothing', () => {
    for (const box of ['row tree-row file', 'file-header']) {
      const styleOfEnd = (end: string, property: string) =>
        cascaded(
          withClass(
            rendered(
              <div className={box}>
                <span className={`path ${end}`}>x</span>
              </div>,
            ),
            ...end.split(' '),
          ),
          property,
        );
      const colorOfEnd = (end: string) => styleOfEnd(end, 'color');
      assert.deepStrictEqual(
        [
          styleOfEnd('path-cut colored', 'display'),
          styleOfEnd('path-cut colored', 'text-overflow'),
        ],
        [undefined, 'ellipsis'],
        box,
      );
      assert.deepStrictEqual(
        [
          colorOfEnd('path-cut'),
          colorOfEnd('path-cut colored'),
          colorOfEnd('path-cut hidden'),
        ],
        [
          'var(--color-foreground)',
          'var(--file-color)',
          'color-mix( in srgb, var(--file-color, var(--color-foreground)) var(--color-hidden-file), transparent )',
        ],
        box,
      );
    }
  });

  test('draws a line in the border color at the end of the column of line numbers, in the diff, side by side too, and the viewer, on a strip of its own there that stays put over the text scrolled sideways, so the numbers stand apart from the text', () => {
    const line = 'var(--color-border)';
    const edge = `inset var(--hairline) 0 ${line}`;
    const inline = rendered(
      <div className="diff-line">
        <span className="number">1</span>
        <span className="number">1</span>
        <span className="split-code">
          <span className="code">a</span>
        </span>
      </div>,
    );
    looks(withClass(inline, 'split-code'), { 'box-shadow': edge });
    looks(withClass(inline, 'code'), { 'box-shadow': undefined });
    const split = rendered(
      <div className="diff-line split-side">
        <span className="number">1</span>
        <span className="split-code">
          <span className="code">a</span>
        </span>
      </div>,
    );
    looks(withClass(split, 'split-code'), { 'box-shadow': edge });
    looks(withClass(split, 'code'), { 'box-shadow': undefined });
    const viewer = rendered(<div className="viewer-gutter numbered" />);
    looks(viewer, {
      position: 'absolute',
      top: '0',
      bottom: 'var(--line-below, 0px)',
      width: 'calc(var(--line-number-width) + var(--line-number-gap))',
      'background-image': `linear-gradient(${line}, ${line})`,
      'background-position':
        'calc(var(--line-number-width) - var(--hairline)) 0',
      'background-size': 'var(--hairline) 100%',
      'background-repeat': 'no-repeat',
    });
  });

  test('names a file on a row one line of the app tall, as tall as the bar below the column, its text centered, with no line under it, its end clear of the wide scrollbar of the text views, so the name stands alike in every tool', () => {
    const row = withClass(
      rendered(
        <section className="column">
          <div className="path-row" />
        </section>,
      ),
      'path-row',
    );
    assert.strictEqual(
      cascaded(row, '--path-row-height'),
      'var(--row-line-height)',
    );
    looks(row, {
      height: 'var(--path-row-height)',
      padding: '0 var(--control-padding)',
      'align-items': 'center',
      'box-sizing': 'border-box',
      'border-bottom': undefined,
    });
    assert.strictEqual(cascaded(row, '--scrollbar-across'), undefined);
    assert.strictEqual(
      cascaded(
        withClass(
          rendered(
            <section className="column viewer">
              <div className="viewer-body" />
            </section>,
          ),
          'viewer-body',
        ),
        '--scrollbar-across',
      ),
      'var(--scrollbar-marked-size)',
    );
    looks(rendered(<div className="file-header" />), {
      height: 'var(--diff-file-height)',
      'line-height': 'var(--diff-file-height)',
      'border-bottom': undefined,
    });
  });

  test('spaces the characters of a path by its font alone in every tool, the terminal, the canvas, the viewer and the commander alike, as a path is written in the font of the app rather than on the grid of the text', () => {
    assert.deepStrictEqual(
      ['path-row', 'commander-pane', 'column terminal', 'column board'].map(
        pathSpacing,
      ),
      Array.from({ length: 4 }, () => undefined),
    );
  });

  test('makes a cell of the terminal as tall and as wide as a character of the diff, so code looks the same in both', () => {
    const panel = withClass(
      rendered(<TerminalTool active post={noop} listen={() => noop} />),
      'terminal-panel',
    );
    assert.strictEqual(
      compact(cascaded(panel, '--terminal-row-height')),
      compact(cascaded(diffView(<DiffViewShown />), '--diff-line-height')),
    );
    assert.strictEqual(
      compact(cascaded(panel, '--terminal-advance')),
      compact(cascaded(diffView(<DiffViewShown />), '--diff-advance')),
    );
  });

  test('lays out the screen the window is sized by in whole cells as the screen of a terminal is laid out, in a column without a frame or a row of its path, so a terminal shown fits its window to the pixel', () => {
    const terminal = rendered(
      <div className="tool-area">
        <TerminalTool active post={noop} listen={() => noop} />
      </div>,
    );
    const probe = rendered(
      <div className="tool-area">
        <CellGridProbe onGrid={noop} />
      </div>,
    );
    assert.deepStrictEqual(
      layoutOf(probe, [
        ['cell-grid-repository'],
        ['cell-grid-columns'],
        ['column', 'terminal'],
        ['column-body', 'terminal-panel'],
        ['cell-grid-screen'],
      ]),
      layoutOf(terminal, [
        ['repository'],
        ['columns', 'terminal-columns'],
        ['column', 'terminal'],
        ['column-body', 'terminal-panel'],
        ['terminal-screen'],
      ]),
    );
    assert.deepStrictEqual(
      [terminal, probe].map((shown) => [
        allWithClass(shown, 'path-row').length,
        cascaded(withClass(shown, 'column', 'terminal'), '--column-line'),
      ]),
      [
        [0, '0px'],
        [0, '0px'],
      ],
    );
  });

  test('counts a column of a code block in a Markdown preview as one character of its font on whole device pixels, spacing its characters to match, as the viewer does, so its boxes keep the code on its grid, as a column of a fraction of a pixel let a row of boxes drift from it', () => {
    const code = withClass(
      rendered(
        <div className="markdown">
          <pre>
            <code className="shown">a</code>
          </pre>
        </div>,
      ),
      'shown',
    );
    looks(code, { 'letter-spacing': 'calc(var(--text-advance) - 1ch)' });
    assert.strictEqual(
      resolved(code, '--text-advance'),
      'round(1ch, var(--device-pixel, 1px))',
    );
  });

  test('lays the code of a code block in a Markdown preview out as a block of its own, so its tabs stop every four columns of its font, as in the viewer and the diff, rather than every eight spaces of the default monospace font of the browser that the pre around it has', () => {
    looks(
      withClass(
        rendered(
          <div className="markdown">
            <pre>
              <code className="shown">{'a\tb'}</code>
            </pre>
          </div>,
        ),
        'shown',
      ),
      { display: 'block', 'tab-size': 'var(--tab-size)' },
    );
  });

  test('spaces the items of a loose list in a Markdown preview by the gap of a paragraph above the paragraph of each, as GitHub does, so an item after one that ends in a nested list stands as far from it as the others do, rather than right under the nested list, which keeps no gap below it, and a list that starts or ends the preview adds no gap at that end', () => {
    const preview = rendered(
      <div className="markdown">
        <ul>
          <li>
            <p>a</p>
            <ul>
              <li>b</li>
            </ul>
          </li>
          <li>
            <p>c</p>
          </li>
        </ul>
        <p>d</p>
        <ol>
          <li>
            <p>e</p>
          </li>
          <li>
            <p>f</p>
          </li>
        </ol>
      </div>,
    );
    assert.deepStrictEqual(tagged(preview, 'p').map(verticalMargins), [
      { top: '0', bottom: 'var(--block-gap)' },
      { top: 'var(--block-gap)', bottom: 'var(--block-gap)' },
      { top: '0', bottom: 'var(--block-gap)' },
      { top: 'var(--block-gap)', bottom: 'var(--block-gap)' },
      { top: 'var(--block-gap)', bottom: '0' },
    ]);
    assert.strictEqual(verticalMargins(tagged(preview, 'ul')[1]).bottom, '0');
  });

  test('colors the links of a Markdown preview in the color of links, the blue of keywords unless a theme sets it apart, rather than in the color of the focus, which stood out brighter than every other blue of the app', () => {
    const preview = rendered(
      <div className="markdown">
        <a href="#end">end</a>
        <a data-link="">docs</a>
      </div>,
    );
    assert.deepStrictEqual(
      tagged(preview, 'a').map((link) => cascaded(link, 'color')),
      ['var(--color-link)', 'var(--color-link)'],
    );
    assert.deepStrictEqual(
      [defaultSettings().colors.light.link, defaultSettings().colors.dark.link],
      ['var(--color-syntax-keyword)', 'var(--color-syntax-keyword)'],
    );
  });

  test('colors inline code inside a link of a Markdown preview as the link itself rather than as a string, so its text matches its underline while keeping the monospace font, and leaves inline code outside links and inside plain anchors in the string color', () => {
    const preview = rendered(
      <div className="markdown">
        <p>
          <a href="https://example.com">
            <code>external</code>
          </a>
          <a data-link="prompt.txt">
            <code>relative</code>
          </a>
          <a data-link="prompt.txt">
            <strong>
              <code>bold</code>
            </strong>
          </a>
          <a>
            <code>plain</code>
          </a>
          <code>outside</code>
        </p>
      </div>,
    );
    const codes = tagged(preview, 'code');
    assert.deepStrictEqual(
      codes.map((code) => cascaded(code, 'color')),
      [
        'inherit',
        'inherit',
        'inherit',
        'var(--color-syntax-string)',
        'var(--color-syntax-string)',
      ],
    );
    for (const code of codes) {
      assert.strictEqual(
        cascaded(code, 'font-family'),
        'var(--monospace-font-family)',
      );
    }
  });

  test('draws an item of a loose task list in a Markdown preview without a bullet, its box out where the bullet was, as an item of a tight one, as the box of a loose item stands at the start of its paragraph rather than in the item itself', () => {
    const preview = rendered(
      <div className="markdown">
        <ul>
          <li>
            <input type="checkbox" disabled /> tight
          </li>
        </ul>
        <ul>
          <li>
            <p>
              <input type="checkbox" disabled /> loose
            </p>
          </li>
          <li>
            <p>plain</p>
          </li>
        </ul>
      </div>,
    );
    assert.deepStrictEqual(
      tagged(preview, 'li').map((item) => cascaded(item, 'list-style')),
      ['none', 'none', undefined],
    );
    for (const box of tagged(preview, 'input')) {
      looks(box, {
        margin: '0 0.3em 0.15em -1.8em',
        'vertical-align': 'middle',
      });
    }
  });

  test('counts a column of the text of a diff as the advance the diff measures for its characters, so what stands on columns of the text stands on those of the diff', () => {
    const view = withClass(diffView(<DiffViewShown />), 'diff-view');
    assert.strictEqual(
      resolved(view, '--text-advance'),
      resolved(view, '--diff-advance'),
    );
  });

  test('sets no font-variant-numeric on the page or on a text input, as Chromium leaves computed font empty while it is set and the cursor of a text box reads it, while a Markdown preview turns proportional numerals back on', () => {
    const page = rendered(
      <body>
        <input className="search-box" type="text" />
        <div className="markdown">
          <p>123</p>
        </div>
      </body>,
    );
    assert.strictEqual(
      resolved(tagged(page, 'input')[0], 'font-variant-numeric'),
      undefined,
    );
    assert.strictEqual(
      resolved(withClass(page, 'markdown'), 'font-variant-numeric'),
      'proportional-nums',
    );
  });

  test('scales inline monospace elements inside Markdown headings proportionally to the heading level and resets their letter-spacing while keeping body and h4 code on the monospace grid', () => {
    const preview = rendered(
      <div className="markdown">
        <h1>
          <code>one</code>
        </h1>
        <h2>
          <a href="#sec">
            <code>two</code>
          </a>
        </h2>
        <h3>
          <kbd>three</kbd>
        </h3>
        <h4>
          <code>four</code>
        </h4>
        <h5>
          <samp>five</samp>
        </h5>
        <h6>{createElement('tt', null, 'six')}</h6>
        <p>
          <code>body</code>
        </p>
      </div>,
    );
    const [h1, h2, h4, body] = tagged(preview, 'code');
    const [h3] = tagged(preview, 'kbd');
    const [h5] = tagged(preview, 'samp');
    const [h6] = tagged(preview, 'tt');
    assert.ok(h1 && h2 && h3 && h4 && h5 && h6 && body);
    for (const [element, scale] of [
      [h1, '2'],
      [h2, '1.5'],
      [h3, '1.25'],
      [h5, '0.875'],
      [h6, '0.85'],
    ] as const) {
      looks(element, {
        'font-family': 'var(--monospace-font-family)',
        'font-size': 'calc(var(--monospace-font-size) * var(--heading-scale))',
        'letter-spacing': 'normal',
      });
      assert.strictEqual(resolved(element, '--heading-scale'), scale);
    }
    for (const element of [h4, body]) {
      looks(element, {
        'font-family': 'var(--monospace-font-family)',
        'font-size': 'var(--monospace-font-size)',
        'letter-spacing': 'calc(var(--text-advance) - 1ch)',
      });
    }
  });
});
