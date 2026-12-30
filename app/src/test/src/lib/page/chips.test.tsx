import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { Chips } from '../../../../lib/page/chips';
import { tipOf } from '../../../../lib/page/tips';
import { named, namedFile } from '../../../../lib/shared/sentences';
import { hinted } from '../../../../lib/page/chipTexts';

suite('Chips', () => {
  test('draws each part of a status as a Chip of its own, drawn as a button of the bar, the names a part names drawn as names, and marks a Chip naming a path so it can give way from its start with a cut-only tooltip', () => {
    const html = renderToStaticMarkup(
      <Chips
        chips={[[named('0123456')], '2 files', [namedFile('C:/a/notes.md')]]}
      />,
    );
    const chips = [
      ...new JSDOM(html).window.document.querySelectorAll('.chip'),
    ];
    assert.deepStrictEqual(
      chips.map((chip) => [chip.className, tipOf(chip)]),
      [
        ['nav-button chip', undefined],
        ['nav-button chip', undefined],
        [
          'nav-button chip path-chip',
          { said: [namedFile('C:/a/notes.md')], at: 'below', cut: true },
        ],
      ],
    );
    assert.strictEqual(
      renderToStaticMarkup(<Chips chips={['3 commits']} />),
      '<span class="nav-button chip"><span class="chip-text">3 commits</span></span>',
    );
  });

  test('hints at what a Chip of a bare number counts by a tooltip', () => {
    assert.strictEqual(
      renderToStaticMarkup(<Chips chips={[hinted('2', 'Files changed')]} />),
      '<span class="nav-button chip" data-tip="Files changed"><span class="chip-text">2</span></span>',
    );
  });
});
