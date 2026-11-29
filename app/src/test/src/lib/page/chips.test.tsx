import * as assert from 'node:assert';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import { Chips } from '../../../../lib/page/chips';
import { named, namedFile } from '../../../../lib/shared/sentences';
import { bullet, hinted } from '../../../../lib/page/chipTexts';

suite('Chips', () => {
  test('draws each part of a status as a Chip of its own, looking like a disabled button, the names a part names drawn as names, and marks a Chip naming a path so it can give way from its start', () => {
    const html = renderToStaticMarkup(
      <Chips
        chips={[[named('0123456')], '2 files', [namedFile('C:/a/notes.md')]]}
      />,
    );
    assert.match(
      html,
      /^<span class="nav-button chip"><span class="chip-text"><code class="name"><span>0123456<\/span><\/code><\/span><\/span><span class="nav-button chip"><span class="chip-text">2 files<\/span><\/span><span class="nav-button chip path-chip"><span class="chip-text"><code class="name named-path">/,
    );
    assert.strictEqual(
      renderToStaticMarkup(<Chips chips={['3 commits']} />),
      '<span class="nav-button chip"><span class="chip-text">3 commits</span></span>',
    );
  });

  test('hints at what a Chip of a bare number counts by a tooltip, and draws a bullet as a dimmed Chip of its own, hidden from screen readers', () => {
    assert.strictEqual(
      renderToStaticMarkup(
        <Chips chips={[bullet, hinted('2', 'Files changed')]} />,
      ),
      '<span class="nav-button chip bullet" aria-hidden="true"><span class="chip-text">·</span></span><span class="nav-button chip" data-tip="Files changed"><span class="chip-text">2</span></span>',
    );
  });
});
