import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { cascaded } from '../../../helpers/cascade';
import { Chips } from '../../../../lib/page/chips';
import { hashed, namedFile } from '../../../../lib/shared/sentences';
import { strings } from '../../../../lib/shared/strings';
import { ComparedPath } from '../../../../tools/diff/page/comparedPath';
import { rendered, withClass } from '../../../helpers/markup';
import { before, looks } from './stylesheetFixtures';

suite('Style', () => {
  test('keeps the Chips of a status bar on one line, each Chip on one line, so a bar never wraps into a second row however much it says', () => {
    looks(rendered(<span className="column-status" />), {
      'flex-wrap': 'nowrap',
      'white-space': 'nowrap',
    });
    looks(rendered(<span className="nav-button chip" />), {
      flex: 'none',
      'white-space': 'nowrap',
    });
  });

  test('lets a Chip naming a path give way when the bar runs out of room, cut from its start so the name at its end stays in sight, the other Chips keeping their width', () => {
    const chips = rendered(
      <span className="column-status">
        <Chips chips={['144 / 837 GB free', [namedFile('C:/a/b/notes.md')]]} />
      </span>,
    );
    looks(withClass(chips, 'path-chip'), {
      flex: '0 1 auto',
      'min-width': '0',
      overflow: 'hidden',
      'justify-content': 'flex-end',
    });
    looks(withClass(withClass(chips, 'path-chip'), 'chip-text'), {
      flex: 'none',
    });
  });

  test('draws a Chip at full strength, as a label of the bar rather than a button turned off, leaving the dimming to buttons that could be pressed but are disabled', () => {
    assert.strictEqual(
      cascaded(rendered(<span className="nav-button chip" />), 'opacity'),
      undefined,
    );
  });

  test('sets the hash a Chip names on the baseline of the text of the app beside it, by the shift the window measures, as its monospace font sat higher in the same row, and a path in the font of the app where it is', () => {
    const hash = rendered(
      <span className="column-status">
        <Chips chips={[[hashed('1a2b3c4')]]} />
      </span>,
    );
    looks(withClass(hash, 'name'), {
      position: 'relative',
      top: 'var(--monospace-baseline-shift, 0px)',
    });
    const path = rendered(
      <span className="column-status">
        <Chips chips={[[namedFile('C:/a/notes.md')]]} />
      </span>,
    );
    looks(withClass(path, 'name'), { position: undefined, top: undefined });
  });

  test('sets the proportional note beside the paths of two files compared in a line of their font and height, so the browser sets the two on one baseline, as each font is rounded to whole pixels in the height of the row by itself, which set the note up to two pixels off them, by other pixels at each scale and font', () => {
    const row = rendered(
      <ComparedPath
        old="C:/a/one.txt"
        changed="C:/a/two.txt"
        notes={[strings.diff.identical]}
      />,
    );
    const note = withClass(row, 'compared-note');
    looks(note, { 'line-height': '0', 'font-family': undefined });
    looks(
      note,
      {
        content: "''",
        'font-family': cascaded(withClass(row, 'path-title'), 'font-family'),
        'font-size': cascaded(withClass(row, 'path-title'), 'font-size'),
        'line-height': cascaded(row, 'line-height'),
      },
      before,
    );
  });

  test('sets every button and Chip of a status bar in one line height, whatever its font, so a hash in monospace and the text of the app beside it sit on one baseline rather than each centered by the line box of its own font', () => {
    const bar = rendered(
      <div className="bars-below">
        <div className="column">
          <header className="column-title">
            <button className="nav-button labelled" />
            <span className="column-status">
              <Chips chips={[[hashed('1a2b3c4')]]} />
            </span>
          </header>
        </div>
      </div>,
    );
    looks(withClass(bar, 'labelled'), {
      'line-height': 'var(--row-line-height)',
    });
    looks(withClass(bar, 'chip'), { 'line-height': 'var(--row-line-height)' });
  });

  test('draws a button whose face is a word, as the 1:1 of the viewer, as wide as its word with the inset of a Chip, so a word on a button never passes for an icon', () => {
    looks(rendered(<button className="nav-button worded" />), {
      flex: 'none',
      width: 'auto',
      'white-space': 'nowrap',
      padding: '0 var(--control-padding)',
    });
  });
});
