import { plainSearch } from '../../../../lib/shared/searchOptions';
import { HighlightWords } from '../../../../lib/page/highlight';
import { searchFilter } from '../../../../lib/shared/filter';
import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { ColumnName } from '../../../../tools/git/page/activeColumn';
import { columnFocusAttribute } from '../../../../lib/page/columnFocus';
import { Column } from '../../../../lib/page/column';
import { StatusLine } from '../../../../lib/page/statusLine';
import { columnsClass } from '../../../../tools/git/page/columnsShown';
import { cascaded } from '../../../helpers/cascade';
import {
  Columns,
  ColumnShown,
  ContextMenuShown,
  NoticesShown,
} from '../../../helpers/styleFixtures';
import { columnTitle, diffView } from '../../../helpers/styleMarkup';
import {
  buttonsWidth,
  columnEdge,
  pixels,
  looks,
  deviceRounded,
  layer,
  hovered,
  focused,
  after,
  halved,
  unwrapped,
} from './stylesheetFixtures';
import { renderedBy } from '../../../helpers/componentFixtures';
import { allWithClass, rendered, withClass } from '../../../helpers/markup';
import {
  CommitColumn,
  NavButtonsShown,
} from '../../../helpers/styleHistoryFixtures';
import {
  DiffFindShown,
  DiffOptionsShown,
  DiffViewShown,
  InlineLine,
} from '../../../helpers/styleDiffFixtures';

function columnVisibility(columns: React.ReactElement) {
  return allWithClass(rendered(columns), 'column').map((column) =>
    cascaded(column, 'visibility'),
  );
}

function lineOf() {
  return rendered(
    <Column status={<StatusLine>+1 −0</StatusLine>}>
      <div />
    </Column>,
  );
}

const shownColumns = (className: string) =>
  allWithClass(
    rendered(
      <div className={className}>
        <section className="column">
          <header className="column-title" />
        </section>
        <section className="column">
          <header className="column-title" />
        </section>
        <section className="column">
          <header className="column-title" />
        </section>
      </div>,
    ),
    'column',
  );

const visibility = (className: string) =>
  shownColumns(className).map((column) => cascaded(column, 'visibility'));

suite('Style', () => {
  test('highlights what a search matched in the search match colors', () => {
    const matches = allWithClass(
      rendered(
        <span>
          <HighlightWords
            text="main and more"
            filter={searchFilter('m', plainSearch)}
          />
        </span>,
      ),
      'match',
    );
    assert.ok(matches.length > 1);
    for (const match of matches) {
      looks(match, {
        color: 'var(--color-search-match-foreground)',
        background: 'var(--color-search-match)',
      });
    }
  });

  test('keeps the title of the Files column clear of its three buttons on the left, spaces the buttons of the Diff column alike, and never squeezes the search field out', () => {
    const files = columnTitle(
      <ColumnShown start={<div className="toolbar all-files" />} />,
    );
    assert.strictEqual(
      pixels(cascaded(files, 'padding-left')),
      buttonsWidth(<CommitColumn />, <ColumnShown start={null} />, 3),
    );
    const gap = cascaded(withClass(files, 'toolbar'), 'gap');
    assert.ok(gap);
    const diff = columnTitle(<ColumnShown start={<DiffOptionsShown />} />);
    const groups = allWithClass(diff, 'toolbar');
    assert.ok(groups.length >= 3, String(groups.length));
    for (const group of groups) {
      looks(group, { gap, border: undefined, padding: undefined });
    }
    assert.ok(
      parseFloat(
        cascaded(
          withClass(rendered(<DiffFindShown />), 'search-box'),
          'min-width',
        ) ?? '',
      ) > 0,
    );
  });

  test('draws every button of a bar alike, whatever group it stands in: the fetch button and its pin, the layout buttons and every other toggle filled as buttons are, switched on in the tint of a toggle and tinted under the pointer as every button, a group filling nothing behind its buttons, as a pinned pair was filled as one and the layout buttons stood in a ground of their own, the hovered one white', () => {
    const nav = rendered(
      <NavButtonsShown autoFetch autoFetchMinutes={5} fetching />,
    );
    const options = rendered(<DiffOptionsShown ignoreWhitespace={false} />);
    for (const group of [
      ...allWithClass(nav, 'toolbar'),
      ...allWithClass(options, 'toolbar'),
    ]) {
      looks(group, { background: undefined, 'box-shadow': undefined });
    }
    const buttons = [
      ...allWithClass(nav, 'nav-button'),
      ...allWithClass(options, 'nav-button'),
    ].filter((button) => !button.classes.includes('chip'));
    assert.ok(buttons.length >= 8, String(buttons.length));
    const switchedOn = buttons.filter((button) =>
      button.classes.includes('active'),
    );
    assert.ok(switchedOn.length >= 3, String(switchedOn.length));
    for (const button of buttons) {
      looks(button, {
        background: button.classes.includes('active')
          ? 'var(--toggle-on-background)'
          : 'var(--button-background)',
        color: 'var(--color-foreground)',
      });
      if (!button.attributes.has('disabled')) {
        looks(
          button,
          {
            background: cascaded(button, 'background'),
            'box-shadow':
              'inset 0 0 0 calc(var(--button-size) / 2) var(--hover-background)',
          },
          hovered,
        );
      }
    }
    const [fetch] = allWithClass(withClass(nav, 'pin-pair'), 'nav-button');
    assert.ok(fetch.attributes.has('disabled'));
    looks(fetch, { opacity: 'var(--muted-opacity)' });
  });

  test('keeps the search fields clear of the edge of a column, every search field one row tall', () => {
    const column = rendered(renderedBy(Column, { children: null }));
    const edge = parseFloat(
      columnEdge(
        <Columns className={columnsClass(true, 'a')} active="commits" />,
      ),
    );
    assert.strictEqual(edge, 0);
    assert.strictEqual(
      cascaded(column, '--search-height'),
      'var(--field-height)',
    );
    assert.strictEqual(
      unwrapped(cascaded(column, '--bar-edge')),
      'var(--bar-space)',
    );
    assert.ok(deviceRounded('bar-space') >= 2);
    const diffFind = rendered(<DiffFindShown />);
    looks(withClass(diffFind, 'search-bar'), {
      '--search-height': 'var(--text-row-height)',
    });
    for (const field of [withClass(diffFind, 'search-box')]) {
      looks(field, { height: 'var(--search-height)' });
    }
    looks(withClass(diffFind, 'search-toggle'), {
      display: 'flex',
      'align-items': 'center',
      'justify-content': 'center',
      'line-height': '1',
    });
  });

  test('draws the edge of a column under menus and notices', () => {
    const edge = layer(
      withClass(
        rendered(
          <Columns className={columnsClass(true, 'a')} active="commits" />,
        ),
        'column',
      ),
      after,
    );
    for (const above of [
      rendered(<ContextMenuShown />),
      rendered(<NoticesShown />),
    ]) {
      assert.ok(layer(above) > edge, above.classes.join(' '));
    }
  });

  test('hides the diff column while a commit or the index has no changes, and the files and the diff while nothing is selected', () => {
    assert.deepStrictEqual(visibility(columnsClass(true, 'a', false)), [
      undefined,
      undefined,
      'hidden',
    ]);
    assert.deepStrictEqual(visibility(columnsClass(true, undefined)), [
      undefined,
      'hidden',
      'hidden',
    ]);
  });

  test('edges every column in the border color, whichever has the keyboard, over their contents but letting the pointer through, as wide as the line it tells the scrollbars it draws, and grays what is selected in the columns without the keyboard, so the blue selection alone tells the column that has it, and outlines nothing in them', () => {
    const names: readonly ColumnName[] = ['commits', 'files', 'diff'];
    for (const active of names) {
      const edges = allWithClass(
        rendered(
          <Columns className={columnsClass(true, 'a')} active={active} />,
        ),
        'column',
      );
      for (const [index, name] of names.entries()) {
        looks(
          edges[index],
          {
            content: "''",
            position: 'absolute',
            '--frame-line': 'var(--column-line)',
            'box-shadow': 'inset 0 0 0 var(--frame-line) var(--color-border)',
            'pointer-events': 'none',
          },
          after,
        );
        assert.strictEqual(
          cascaded(edges[index], '--selection-background'),
          name === active ? undefined : 'var(--resting-selection-background)',
          `${name} while ${active} has the keyboard`,
        );
      }
    }
    const focusable = allWithClass(
      diffView(<DiffViewShown />, <InlineLine kind="added" />),
    ).filter((element) => element.attributes.has(columnFocusAttribute));
    assert.strictEqual(focusable.length, 1);
    looks(focusable[0], { outline: 'none' }, focused);
  });

  test('types in a search box in the monospace font of the code it searches, and in the font of the app where it searches what is written in it', () => {
    looks(withClass(rendered(<DiffFindShown />), 'search-box-input'), {
      'font-family': 'var(--monospace-font-family)',
      'font-size': 'var(--monospace-font-size)',
    });
  });

  test('writes a status line in the font of the app under every view, as a bar of buttons, the code of the view above it or not', () => {
    looks(
      withClass(rendered(<StatusLine>Col 12</StatusLine>), 'column-status'),
      { 'font-family': undefined, 'font-size': undefined },
    );
  });

  test('draws the text of a status line in the color of the text it sits under, not muted, as what it says is read as the text of the column', () => {
    looks(
      withClass(
        rendered(<StatusLine>12 files changed</StatusLine>),
        'column-status',
      ),
      { color: 'var(--color-foreground)' },
    );
  });

  test('lays the Chips of a status in the bar of its column, before its buttons, as tall as the bar holds them, the gap between them that of the buttons, giving way when the bar runs out of room rather than pushing the buttons out', () => {
    looks(withClass(lineOf(), 'column-status'), {
      flex: '0 1 auto',
      display: 'flex',
      gap: 'var(--bar-space)',
      'min-width': '0',
      overflow: 'hidden',
      height: undefined,
      'box-shadow': undefined,
    });
  });

  test('mutes the search placeholders like other muted text', () => {
    for (const field of [
      withClass(rendered(<DiffFindShown />), 'search-box-input'),
    ]) {
      looks(
        field,
        { color: 'var(--muted-foreground)' },
        { pseudoElement: '::placeholder' },
      );
    }
  });

  test('grabs a column edge over the gap between the columns without painting it, even while dragging', () => {
    const resizer = withClass(
      rendered(<Columns className={columnsClass(true, 'a')} />),
      'resizer',
    );
    looks(resizer, {
      width: '6px',
      right: `calc(-${halved(cascaded(resizer, 'width'))} - var(--gutter-width) / 2)`,
      cursor: 'col-resize',
    });
    for (const states of [{}, hovered]) {
      looks(
        resizer,
        { background: undefined, 'background-color': undefined },
        states,
      );
    }
    looks(rendered(<body className="resizing" />), {
      cursor: 'col-resize',
    });
  });

  test('hides every column but the commits while no commit is selected', () => {
    assert.deepStrictEqual(
      columnVisibility(<Columns className={columnsClass(true, undefined)} />),
      [undefined, 'hidden', 'hidden'],
    );
    assert.deepStrictEqual(
      columnVisibility(<Columns className={columnsClass(true, 'a')} />),
      [undefined, undefined, undefined],
    );
  });

  test('hides the diff while the commit selected has no change to show, keeping its place', () => {
    assert.deepStrictEqual(
      columnVisibility(<Columns className={columnsClass(true, 'a', false)} />),
      [undefined, undefined, 'hidden'],
    );
  });

  test('spaces the button of the menu of the path from the zoom before it as the buttons of a bar are spaced, though the zoom sets the bar without gaps to hide what does not fit', () => {
    const actions = withClass(
      rendered(
        <div className="bars-below">
          <section className="column">
            <header className="column-title">
              <div className="toolbar column-actions">
                <div className="toolbar zoom-control" />
                <button className="nav-button path-menu-button" />
              </div>
            </header>
          </section>
        </div>,
      ),
      'column-actions',
    );
    looks(actions, { gap: '0' });
    looks(withClass(actions, 'path-menu-button'), {
      'margin-left': 'var(--bar-space)',
    });
  });

  test('displays the zoom percentage button with the standard bar spacing across every tool and reserves width for four digits via a zero-height sizer so switching between 2, 3, and 4 digits never shifts neighboring buttons', () => {
    for (const className of ['viewer', 'viewer editor', 'terminal', 'diff']) {
      const percent = withClass(
        rendered(
          <div className={className}>
            <div className="toolbar zoom-control">
              <button
                type="button"
                className="nav-button worded zoom-percent"
              />
            </div>
          </div>,
        ),
        'zoom-percent',
      );
      looks(percent, {
        display: 'inline-grid',
        'grid-template-rows': '1fr 0',
        gap: '0',
        padding: '0 var(--bar-space)',
      });
      looks(
        percent,
        {
          content: "'1600%'",
          height: '0',
          visibility: 'hidden',
        },
        { pseudoElement: '::after' },
      );
    }
  });

  test('draws no frame around the columns of the settings, as around those of no other tool', () => {
    for (const columns of [
      'board-columns',
      'compare-columns',
      'http-columns',
      'paint-columns',
      'settings-columns',
      'viewer-columns',
    ]) {
      const page = rendered(
        <div className={`columns bars-below ${columns}`}>
          <section className="column" />
        </div>,
      );
      assert.strictEqual(
        cascaded(withClass(page, 'column'), '--column-line'),
        '0px',
        columns,
      );
    }
  });
});
