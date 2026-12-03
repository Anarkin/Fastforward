import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { defaultTabSize } from '../../../../lib/shared/tabSize';
import { diffView, shownRow } from '../../../helpers/styleMarkup';
import { cascaded } from '../../../helpers/cascade';
import { bodyVariable, compact, looks } from './stylesheetFixtures';
import { layoutVariables } from '../../../../components/diff/page/textLayout';
import { allWithClass, rendered, withClass } from '../../../helpers/markup';
import {
  DiffViewShown,
  InlineLine,
  SplitLine,
} from '../../../helpers/styleDiffFixtures';

const inlineCode = (wordWrap: boolean) =>
  withClass(
    shownRow(
      diffView(
        <DiffViewShown wordWrap={wordWrap} />,
        <InlineLine kind="added" />,
      ),
    ),
    'code',
  );
const sideCodes = (wordWrap: boolean) =>
  allWithClass(
    shownRow(
      diffView(
        <DiffViewShown sideBySide wordWrap={wordWrap} />,
        <SplitLine left="" right="" />,
      ),
    ),
    'split-side',
  ).map((side) => withClass(side, 'code'));

suite('Style', () => {
  test('wraps long lines of code at spaces, breaking a word only where it would not fit, in rows as tall as their lines', () => {
    const inline = shownRow(
      diffView(<DiffViewShown wordWrap />, <InlineLine kind="added" />),
    );
    looks(inline, { width: '100%' });
    looks(withClass(inline, 'diff-line'), {
      height: 'auto',
      'min-height': 'var(--diff-line-height)',
    });
    looks(withClass(inline, 'code'), {
      'white-space': 'pre-wrap',
      'overflow-wrap': 'anywhere',
      'min-width': '0',
    });
    const split = shownRow(
      diffView(
        <DiffViewShown sideBySide wordWrap />,
        <SplitLine left="removed" right="added" />,
      ),
    );
    for (const side of allWithClass(split, 'split-code')) {
      looks(withClass(side, 'code'), {
        display: 'block',
        transform: 'none',
        'white-space': 'pre-wrap',
      });
    }
  });

  test('ends the lines scrolled sideways a padding before the edge, on both sides alike, and wraps the text of the diff, the viewer and the editor inside one right padding, two columns for a blank hanging at the end of a row and the sign of its break, then a gap, as the scrollbar has a strip of its own and covers nothing', () => {
    const padding = { 'padding-right': 'var(--diff-code-padding)' };
    looks(inlineCode(false), padding);
    const [, right] = sideCodes(false);
    looks(right, padding);

    const editor = withClass(
      rendered(
        <div className="editor-surface wrapped">
          <div className="editor-scroller">
            <div className="editor-content" />
          </div>
        </div>,
      ),
      'editor-content',
    );
    for (const wrapped of [
      inlineCode(true),
      ...sideCodes(true),
      rendered(<div className="viewer-rows wrapped numbered" />),
      editor,
    ]) {
      assert.strictEqual(
        compact(cascaded(wrapped, 'padding-right')),
        'calc(2 * var(--text-advance) + var(--wrap-gap))',
        wrapped.classes.join(' '),
      );
    }
    assert.strictEqual(
      bodyVariable('wrap-gap'),
      'calc(8 * var(--zoomed-pixel))',
    );
  });

  test('draws a tab in the code as wide as the wrapping and the hidden changes count it', () => {
    for (const wordWrap of [false, true]) {
      looks(
        withClass(
          shownRow(
            diffView(
              <DiffViewShown wordWrap={wordWrap} />,
              <InlineLine kind="context" />,
            ),
          ),
          'code',
        ),
        { 'tab-size': 'var(--diff-tab-size)' },
      );
    }
    assert.strictEqual(
      layoutVariables()['--diff-tab-size'],
      String(defaultTabSize),
    );
  });
});
