import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { afterAll, suite, test } from 'vitest';
import {
  proseCopies,
  selectedCopy,
} from '../../../../../tools/viewer/page/markdownOccurrences';

const { window } = new JSDOM('<!doctype html><body></body>');
const { document } = window;

const shown = (html: string) => {
  const root = document.createElement('div');
  root.innerHTML = html;
  document.body.replaceChildren(root);
  return root;
};

const selecting = (
  start: Node,
  startOffset: number,
  end: Node,
  endOffset: number,
) => {
  const selection = document.getSelection();
  assert.ok(selection);
  selection.removeAllRanges();
  const range = document.createRange();
  range.setStart(start, startOffset);
  range.setEnd(end, endOffset);
  selection.addRange(range);
  return selection;
};

const textOf = (range: StaticRange) => {
  const live = document.createRange();
  live.setStart(range.startContainer, range.startOffset);
  live.setEnd(range.endContainer, range.endOffset);
  return live.toString();
};

const noCode = () => undefined;

const blockCode = (element: Element) =>
  element.getAttribute('data-block') === null ? undefined : 'shells';

suite('Occurrences in a Markdown preview', () => {
  afterAll(() => window.close());

  test('marks the copies of what is selected in the preview as the other views mark them, trimmed, on one line and of 200 characters at most, and nothing for a selection outside it or of nothing', () => {
    const root = shown('<p>run the shells</p><p>other</p>');
    const outside = document.createElement('p');
    outside.textContent = 'shells elsewhere';
    document.body.append(outside);
    const [first, second] = root.querySelectorAll('p');
    const text = first?.firstChild;
    const other = second?.firstChild;
    const away = outside.firstChild;
    assert.ok(text && other && away);
    assert.deepStrictEqual(
      [
        selectedCopy(selecting(text, 7, text, 14), root),
        selectedCopy(selecting(text, 8, text, 14), root),
        selectedCopy(selecting(text, 4, text, 4), root),
        selectedCopy(selecting(text, 8, other, 5), root),
        selectedCopy(selecting(away, 0, away, 6), root),
      ],
      ['shells', 'shells', undefined, undefined, undefined],
    );
    const long = shown(`<p>${'a'.repeat(201)}</p>`).querySelector(
      'p',
    )?.firstChild;
    assert.ok(long);
    assert.strictEqual(
      selectedCopy(selecting(long, 0, long, 201), long.parentElement ?? root),
      undefined,
    );
  });

  test('finds the copies in the prose of the preview in its case, within words too, across bold and inline code, as the other views find the copies of a selection, leaving the blocks of code drawn as cells to mark their own', () => {
    const root = shown(
      [
        '<p>The <code>.shells</code> test starts real shells and <b>Shells</b></p>',
        '<pre><code data-block="1">shells</code></pre>',
        '<p>subshells</p>',
      ].join(''),
    );
    assert.deepStrictEqual(proseCopies(root, blockCode, 'shells').map(textOf), [
      'shells',
      'shells',
      'shells',
    ]);
    assert.deepStrictEqual(proseCopies(root, noCode, undefined), []);
  });

  test('leaves the copy that is selected out of the copies it marks, as the selection draws it, so its text keeps the color of a selection, the others marked', () => {
    const root = shown('<p>shells and shells</p>');
    const text = root.querySelector('p')?.firstChild;
    assert.ok(text);
    const chosen = document.createRange();
    chosen.setStart(text, 'shells and '.length);
    chosen.setEnd(text, 'shells and shells'.length);
    const marked = proseCopies(root, noCode, 'shells', chosen);
    assert.deepStrictEqual(
      marked.map((range) => [range.startOffset, range.endOffset]),
      [[0, 6]],
    );
  });
});
