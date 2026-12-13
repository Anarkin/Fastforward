import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { columnsClass } from '../../../../tools/git/page/columnsShown';
import { TabBar } from '../../../../shell/page/tabBar';
import { cascaded } from '../../../helpers/cascade';
import { Columns, TabBarIn, TabBarShown } from '../../../helpers/styleFixtures';
import { worktree } from '../../../helpers/styleMarkup';
import {
  keyframe,
  noop,
  looks,
  bodyVariable,
  lengthOf,
  paddingOf,
  layer,
  hovered,
  after,
} from './stylesheetFixtures';
import { createShellStore, ShellStore } from '../../../../shell/page/store';
import { tabsStore } from '../../../helpers/componentFixtures';
import { createElement } from 'react';
import { stylesheet } from '../../../helpers/pageSources';
import {
  allWithClass,
  rendered,
  withClass,
  type MarkupElement,
} from '../../../helpers/markup';
import { WorktreeBarShown } from '../../../helpers/styleHistoryFixtures';

function TabRow({
  count,
  active,
}: {
  readonly count: number;
  readonly active: string;
}) {
  return (
    <ShellStore
      value={tabsStore(
        ['a', 'b', 'c'].slice(0, count).map((name) => ({
          id: `/${name}`,
          tool: 'git' as const,
          root: `/${name}`,
          name,
        })),
        active,
      )}
    >
      <TabBar />
    </ShellStore>
  );
}

function appIconSpacing(
  tabBar: React.ReactElement,
  variables?: Readonly<Record<string, string>>,
) {
  const bar = rendered(tabBar);
  const menu = withClass(bar, 'menu-button');
  const button = withClass(menu, 'nav-button');
  const icon = withClass(menu, 'title-bar-icon');
  const iconWidth = lengthOf(cascaded(icon, 'width'), variables);
  const insideLeft = lengthOf(paddingOf(button).left, variables);
  const insideRight =
    lengthOf(cascaded(button, 'width'), variables) - insideLeft - iconWidth;
  const leading =
    lengthOf(paddingOf(withClass(bar, 'tabs')).left, variables) + insideLeft;
  const trailing =
    insideRight +
    lengthOf(cascaded(menu, 'margin-right'), variables) +
    lengthOf(cascaded(withClass(bar, 'tabs'), 'gap'), variables);
  return { leading, trailing, tabStart: leading + iconWidth + trailing };
}

function tabStrip(maximized: boolean, overflowing: boolean): MarkupElement {
  return withClass(
    rendered(
      createElement(
        'div',
        maximized ? { 'data-maximized': '' } : {},
        createElement(
          'nav',
          { className: 'tabs' },
          createElement('div', {
            className: overflowing ? 'tab-strip overflowing' : 'tab-strip',
          }),
        ),
      ),
    ),
    'tab-strip',
  );
}

suite('Style', () => {
  test('grows an opened tab from nothing and shrinks a closed one to nothing, its gap with it, as Chrome does, clipping what does not fit yet', () => {
    const bar = rendered(
      <nav className="tabs">
        <div className="tab active opening" />
        <div className="tab closing" />
      </nav>,
    );
    const [opening, closing] = allWithClass(bar, 'tab');
    looks(opening, {
      'overflow-x': 'clip',
      animation: 'tab-open 0.2s ease-out',
    });
    looks(closing, {
      'overflow-x': 'clip',
      'pointer-events': 'none',
      animation: 'tab-close 0.2s ease-out forwards',
    });
    const gone = keyframe('tab-open', 'from');
    assert.ok(gone);
    assert.strictEqual(keyframe('tab-close', 'to'), gone);
    for (const declaration of [
      'width: 0;',
      'min-width: 0;',
      'padding-right: 0;',
      'padding-left: 0;',
      'border-right-width: 0;',
      'border-left-width: 0;',
      'margin-right: calc(-1 * var(--tab-list-gap));',
    ]) {
      assert.ok(gone.includes(declaration), declaration);
    }
  });

  test('keeps the repository tabs on one row, shrinking them as Chrome does rather than wrapping them, down to a letter or two of the name beside the close button, every tab as narrow as the open one may be, so a tab opened takes no room from the others and moves none of them', () => {
    looks(withClass(rendered(<TabBarShown />), 'tab-list'), {
      'flex-wrap': 'nowrap',
      overflow: undefined,
      'overflow-x': undefined,
    });
    looks(withClass(rendered(<TabBarShown />), 'tab-strip'), {
      display: 'flex',
      'flex-wrap': undefined,
      'align-items': 'flex-end',
      'flex-shrink': '1',
      'min-width': '0',
    });
    const [active, other] = allWithClass(rendered(<TabBarShown />), 'tab');
    const icon = cascaded(withClass(active, 'tool-icon'), 'width');
    const name = cascaded(withClass(active, 'tab-name'), 'min-width');
    const { left } = paddingOf(active);
    const minWidth = `calc( ${left} + ${icon} + ${name} + 3 * var(--bar-space) + var(--tab-height) )`;
    looks(active, {
      'flex-shrink': '1',
      'box-sizing': 'border-box',
      'min-width': minWidth,
    });
    looks(other, {
      'flex-shrink': '1',
      'box-sizing': 'border-box',
      'min-width': minWidth,
    });
    for (const tab of [active, other]) {
      looks(withClass(tab, 'tab-name'), {
        'min-width': '2ch',
        overflow: 'hidden',
        'text-overflow': 'ellipsis',
      });
    }
    for (const button of [
      withClass(active, 'tab-close'),
      withClass(rendered(<TabBarShown />), 'tab-add'),
    ]) {
      looks(button, { flex: 'none' });
    }
  });

  test('makes every repository tab 200 pixels wide, however short or long its name, with its close button at its right edge, sharing the room out alike once they no longer fit, so a short name is not cut down sooner than a long one', () => {
    for (const tab of allWithClass(rendered(<TabBarShown />), 'tab')) {
      looks(tab, {
        flex: undefined,
        'flex-grow': undefined,
        'flex-basis': undefined,
        'flex-shrink': '1',
        'box-sizing': 'border-box',
        width: '200px',
        'max-width': undefined,
      });
      looks(withClass(tab, 'tab-close'), { 'margin-left': 'auto' });
    }
  });

  test('makes every repository tab one line of the app tall, as tall as the menu button of the app beside them, as a height of its own rather than its content, padding and border added up, as Chromium draws a border of a pixel on whole device pixels and the tab came out half a device pixel short at 125% and a whole one at 150%', () => {
    assert.strictEqual(bodyVariable('tab-height'), 'var(--row-line-height)');
    const shownBar = rendered(<TabBarShown />);
    const button = cascaded(withClass(shownBar, 'menu-button'), 'height');
    assert.strictEqual(button, 'var(--tab-height)');
    for (const tab of allWithClass(shownBar, 'tab')) {
      looks(tab, { height: button, 'box-sizing': 'border-box' });
    }
  });

  test('pads a repository tab by the bar space on the left and right, with its close button flush to the right edge only while hovered or focused within', () => {
    const [tab] = allWithClass(rendered(<TabBarShown />), 'tab');
    assert.ok(tab);
    const { top, right, bottom, left } = paddingOf(tab);
    assert.strictEqual(top, '0');
    assert.strictEqual(bottom, '0');
    assert.strictEqual(left, 'var(--bar-space)');
    assert.strictEqual(right, 'var(--bar-space)');
    const close = withClass(tab, 'tab-close');
    looks(close, {
      display: 'flex',
      width: '0',
      height: '0',
      'pointer-events': 'none',
    });
    looks(
      close,
      {
        display: 'flex',
        width: 'var(--row-line-height)',
        height: 'var(--row-line-height)',
        'margin-right': 'calc(-1 * var(--bar-space))',
      },
      { hover: tab },
    );
  });

  test("rounds the repository tabs by the one radius of the app, as the sheet's corners and the worktree chips, which is none for now, every corner square", () => {
    assert.strictEqual(bodyVariable('radius'), '0px');
    for (const tab of allWithClass(rendered(<TabBarShown />), 'tab')) {
      looks(tab, { 'border-radius': 'var(--radius)' });
    }
  });

  test('hides the close button of a tab when not hovered or focused within without removing it from keyboard focus order, giving the extra room to the tab title without shifting tab widths', () => {
    const [, other] = allWithClass(rendered(<TabBarShown />), 'tab');
    const close = withClass(other, 'tab-close');
    looks(close, {
      display: 'flex',
      flex: 'none',
      width: '0',
      height: '0',
      margin: '0 0 0 calc(-1 * var(--space))',
      overflow: 'hidden',
      'pointer-events': 'none',
    });
    looks(
      close,
      {
        display: 'flex',
        width: 'var(--row-line-height)',
        height: 'var(--row-line-height)',
        'pointer-events': undefined,
      },
      { hover: other },
    );
    looks(
      close,
      {
        display: 'flex',
        width: 'var(--row-line-height)',
        height: 'var(--row-line-height)',
        'pointer-events': undefined,
      },
      { focus: close },
    );
  });

  test("shrinks a repository tab's folder away before its name", () => {
    const [, tab] = allWithClass(rendered(<TabBarShown />), 'tab');
    looks(withClass(tab, 'tab-folder'), {
      'min-width': '0',
      overflow: 'hidden',
      'text-overflow': 'ellipsis',
    });
    assert.ok(
      Number(cascaded(withClass(tab, 'tab-folder'), 'flex-shrink')) >
        Number(cascaded(withClass(tab, 'tab-name'), 'flex-shrink') ?? '1'),
    );
  });

  test('lays the repository tabs out as ever while they fit, cutting nothing off, and never drags the window by them, as the places the window is dragged by would stay put while they scroll', () => {
    for (const maximized of [false, true]) {
      looks(tabStrip(maximized, false), {
        'overflow-x': undefined,
        'padding-left': undefined,
        'padding-right': undefined,
        'padding-top': undefined,
        'padding-bottom': undefined,
        margin: undefined,
        'margin-top': undefined,
        'margin-bottom': undefined,
        '-webkit-app-region': 'no-drag',
      });
    }
  });

  test('scrolls the repository tabs sideways without a scrollbar once even their narrowest is too wide, as Chrome does, scrolled by the wheel alone so it gets no overlay scrollbar over the tabs, leaving room above them in a maximized window for a tab to reach up, so that is not cut off, every tab a box of its own within the strip', () => {
    const [, other] = allWithClass(rendered(<TabBarIn maximized />), 'tab');
    const reach = cascaded(other, 'height', { pseudoElement: '::before' });
    for (const maximized of [false, true]) {
      looks(tabStrip(maximized, true), {
        'overflow-x': 'hidden',
        'padding-left': undefined,
        'padding-right': undefined,
        'margin-left': undefined,
        'margin-right': undefined,
        'padding-top': maximized ? reach : undefined,
        'margin-top': maximized ? `calc(-1 * ${reach})` : undefined,
        'padding-bottom': undefined,
        'margin-bottom': undefined,
      });
    }
  });

  test('leaves room beside the repository tabs to drag the window by, however many are open', () => {
    const list = withClass(rendered(<TabBarShown />), 'tab-list');
    looks(list, { '-webkit-app-region': undefined });
    assert.ok(parseFloat(cascaded(list, 'padding-right') ?? '0') >= 32);
  });

  test('drags the window by the tab row, clear of the window buttons, but not by its tabs and buttons', () => {
    const css = stylesheet();
    assert.match(css, /\n\.tabs \{[^}]*-webkit-app-region: drag;/);
    assert.match(
      css,
      /\n\.tabs \{[^}]*100vw - env\(titlebar-area-x, 0px\) - env\(titlebar-area-width, 100vw\)[^}]*calc\(\s*env\(titlebar-area-x, 0px\) \+ var\(--app-icon-margin\) -\s*var\(--app-icon-padding\)\s*\);/,
    );
    assert.match(
      css,
      /:root\[data-platform='darwin'\] \.tabs \{[^}]*padding-left: 78px;/,
    );
    assert.match(
      css,
      /\.tabs \.tab,\n\.tabs \.tab-add,\n\.tabs \.menu-button \{[^}]*-webkit-app-region: no-drag;/,
    );
  });

  test('spaces the worktrees as far apart as the row is from the edge above it and as the buttons below them are apart, rather than by the wider gap between the tabs of the app', () => {
    const bar = rendered(
      <WorktreeBarShown worktrees={[worktree('a'), worktree('b')]} />,
    );
    looks(withClass(bar, 'worktrees'), {
      padding: 'var(--gutter-width) var(--gutter-width) 0',
    });
    looks(withClass(bar, 'tab-list'), {
      'column-gap': 'var(--gutter-width)',
    });
  });

  test('sizes a worktree as the worded buttons of a bar, a line of the text of the app tall and as far in from its sides, so the buttons above the columns and below them look alike', () => {
    const tab = withClass(
      rendered(<WorktreeBarShown worktrees={[worktree('a'), worktree('b')]} />),
      'tab',
    );
    looks(tab, {
      height: 'var(--row-line-height)',
      padding: '0 var(--bar-space)',
    });
    looks(rendered(<button className="nav-button worded" />), {
      padding: '0 var(--bar-space)',
    });
  });

  test('wraps the worktrees onto more rows rather than scrolling them sideways', () => {
    looks(
      withClass(
        rendered(
          <WorktreeBarShown worktrees={[worktree('a'), worktree('b')]} />,
        ),
        'tab-list',
      ),
      {
        'flex-wrap': 'wrap',
        overflow: undefined,
        'overflow-x': undefined,
      },
    );
  });

  test('draws the active repository tab in the toggle-on blue color, disconnected from the panel below by the bar space', () => {
    const [tab, other] = allWithClass(rendered(<TabBarShown />), 'tab');
    assert.ok(tab.classes.includes('active'));
    looks(tab, {
      background: 'var(--toggle-on-background)',
      'border-radius': 'var(--radius)',
      'margin-bottom': cascaded(other, 'margin-bottom'),
      'border-bottom-color': undefined,
    });
    looks(tab, { background: undefined, height: 'var(--bar-space)' }, after);
    assert.strictEqual(cascaded(other, 'background', after), undefined);
    for (const pseudoElement of ['::before', '::after']) {
      assert.strictEqual(
        cascaded(tab, 'box-shadow', { pseudoElement }),
        undefined,
      );
    }
    assert.strictEqual(
      bodyVariable('repository-background'),
      'var(--color-panel-background)',
    );
    looks(withClass(rendered(<div className="repository" />), 'repository'), {
      background: 'var(--repository-background)',
    });
  });

  test('keeps the name of a repository tab where it was once the tab is opened, the open tab padded and spaced from the sheet as every other', () => {
    const [active, other] = allWithClass(rendered(<TabBarShown />), 'tab');
    assert.ok(active.classes.includes('active'));
    assert.deepStrictEqual(paddingOf(active), paddingOf(other));
    assert.strictEqual(
      cascaded(active, 'margin-bottom'),
      cascaded(other, 'margin-bottom'),
    );
  });

  test('highlights a repository tab not open on hover as a box stopping short of the sheet, as Chrome does, its name and close button in the middle of it, still picking the tab from the gap under it', () => {
    const other = allWithClass(rendered(<TabBarShown />), 'tab').find(
      (tab) => !tab.classes.includes('active'),
    );
    assert.ok(other);
    const gap = cascaded(other, 'margin-bottom');
    assert.ok(lengthOf(gap) > 0);
    assert.strictEqual(paddingOf(other).top, paddingOf(other).bottom);
    looks(other, { background: 'var(--hover-background)' }, hovered);
    looks(
      other,
      {
        content: "''",
        position: 'absolute',
        top: '100%',
        left: '0',
        right: '0',
        height: gap,
      },
      after,
    );
  });

  test('omits vertical dividers between repository tabs, spacing them cleanly by the tab list gap', () => {
    assert.strictEqual(bodyVariable('tab-divider'), undefined);
    assert.strictEqual(lengthOf(bodyVariable('tab-list-gap')), 4);
    assert.strictEqual(
      cascaded(
        withClass(rendered(<TabRow count={3} active="/b" />), 'tab-strip'),
        'gap',
      ),
      'inherit',
    );
    assert.deepStrictEqual(
      allWithClass(rendered(<TabRow count={3} active="/b" />), 'tab-divider'),
      [],
    );
  });

  test('drags the window by a lone repository tab, as Chrome does, there being no tab to move it past, but not by its close button', () => {
    const [lone] = allWithClass(
      rendered(<TabRow count={1} active="/a" />),
      'tab',
    );
    looks(lone, { '-webkit-app-region': 'drag' });
    looks(withClass(lone, 'tab-close'), { '-webkit-app-region': 'no-drag' });
    for (const tab of allWithClass(
      rendered(<TabRow count={2} active="/a" />),
      'tab',
    )) {
      looks(tab, { '-webkit-app-region': 'no-drag' });
    }
  });

  test('leaves a lone tab to the app while another window could take it, as dragging it then moves its window into that one rather than letting the system move the window', () => {
    const [lone] = allWithClass(
      rendered(
        <ShellStore
          value={createShellStore(noop, {
            tabs: [{ id: '/a', tool: 'git', root: '/a', name: 'a' }],
            active: '/a',
            tearsOff: true,
            windows: [{ id: '2', name: 'b' }],
          })}
        >
          <TabBar />
        </ShellStore>,
      ),
      'tab',
    );
    looks(lone, { '-webkit-app-region': 'no-drag' });
  });

  test('keeps a repository tab dragged over the others and right under the pointer, while the others slide into their places', () => {
    const row = rendered(
      <nav className="tabs">
        <div className="tab active dragging" />
        <div className="tab" />
      </nav>,
    );
    const [dragged, other] = allWithClass(row, 'tab');
    looks(dragged, { transition: 'none' });
    looks(other, { 'z-index': undefined });
    assert.ok(layer(dragged) > 0);
    assert.match(
      cascaded(other, 'transition') ?? '',
      /^transform \S+ ease-out$/,
    );
  });

  test('shapes the button opening a repository as the app button, standing as high and as tall at the foot of the row, with no gap of its own before it', () => {
    const bar = rendered(<TabBarShown />);
    const add = withClass(bar, 'tab-add');
    const app = withClass(withClass(bar, 'menu-button'), 'nav-button');
    assert.ok(add.classes.includes('nav-button'));
    looks(add, {
      width: cascaded(app, 'width'),
      height: cascaded(app, 'height'),
      'border-radius': cascaded(app, 'border-radius'),
      'align-self': 'flex-end',
      margin: '0 0 var(--bar-space)',
      background: 'var(--button-background)',
    });
    looks(
      add,
      {
        'box-shadow': cascaded(app, 'box-shadow', { hover: app }),
        background: 'var(--button-background)',
      },
      hovered,
    );
  });

  test('sizes a pinned tab to match the + button while padding its icon evenly so pinning and unpinning never jump or clip it', () => {
    const bar = rendered(
      <ShellStore
        value={tabsStore(
          [
            { id: '/a', tool: 'git', root: '/a', name: 'a', pinned: true },
            { id: '/b', tool: 'git', root: '/b', name: 'b' },
          ],
          '/a',
        )}
      >
        <TabBar />
      </ShellStore>,
    );
    const [pinned] = allWithClass(bar, 'tab');
    const add = withClass(bar, 'tab-add');
    looks(pinned, {
      width: cascaded(add, 'width'),
      'min-width': cascaded(add, 'width'),
      'flex-shrink': '0',
      'justify-content': undefined,
      padding: '0 var(--app-icon-padding)',
    });
    assert.match(
      keyframe('tab-pin', 'from') ?? '',
      /padding-left:\s*var\(--bar-space\);/,
    );
    assert.match(
      keyframe('tab-unpin', 'from') ?? '',
      /padding-left:\s*var\(--app-icon-padding\);/,
    );
  });

  test('reaches each tab up to the top of a maximized window, the open one too, so the pointer flung there highlights and picks it, but not while the window is smaller', () => {
    const before = { pseudoElement: '::before' };
    for (const tab of allWithClass(rendered(<TabBarIn maximized />), 'tab')) {
      looks(
        tab,
        {
          content: "''",
          position: 'absolute',
          bottom: '100%',
          left: '0',
          right: '0',
          height: 'var(--tabs-top)',
          '-webkit-app-region': 'no-drag',
        },
        before,
      );
      looks(tab, { position: 'relative' });
    }
    const [, small] = allWithClass(
      rendered(<TabBarIn maximized={false} />),
      'tab',
    );
    looks(small, { content: undefined }, before);
    assert.match(
      cascaded(
        withClass(rendered(<TabBarIn maximized />), 'tabs'),
        'padding',
      ) ?? '',
      /^var\(--tabs-top\)\s/,
    );
  });

  test('keeps the tab row as tall with no repository open as with tabs in it, so it does not jump as the first opens', () => {
    const tab = allWithClass(rendered(<TabBarShown />), 'tab').find(
      (each) => !each.classes.includes('active'),
    );
    assert.ok(tab);
    const height = cascaded(tab, 'height');
    const gap = cascaded(tab, 'margin-bottom');
    looks(withClass(rendered(<TabBarShown />), 'tab-list'), {
      'min-height': `calc(${height} + ${gap})`,
    });
  });

  test("leaves a straight run of the sheet's edge between its rounded corner and the curve out of its first tab, past the app's icon", () => {
    const { tabStart } = appIconSpacing(<TabBarShown />);
    const gutter = lengthOf('var(--gutter-width)');
    const corner = lengthOf('var(--radius)');
    const run = tabStart - gutter - 2 * corner;
    assert.ok(run >= gutter, String(run));
  });

  test("leaves as much room after the app's icon, up to the side of the first tab, as before it, from the edge of the window", () => {
    for (const variables of [
      undefined,
      { 'device-pixel': '0.8px', 'font-size': '13px', 'line-height': '1.4' },
    ]) {
      const { leading, trailing } = appIconSpacing(<TabBarShown />, variables);
      assert.ok(leading > 0, String(leading));
      assert.ok(
        Math.abs(trailing - leading) < 1e-9,
        `${trailing} !== ${leading}`,
      );
    }
  });

  test("draws the app's icon square, in a square button rounded like the cards, so it opens the menu and shows it is pressed or hovered like the tabs' other buttons", () => {
    const menu = withClass(rendered(<TabBarShown />), 'menu-button');
    const button = withClass(menu, 'nav-button');
    const icon = withClass(menu, 'title-bar-icon');
    assert.strictEqual(cascaded(icon, 'height'), cascaded(icon, 'width'));
    assert.strictEqual(cascaded(button, 'height'), cascaded(button, 'width'));
    assert.ok(
      lengthOf(cascaded(button, 'width')) > lengthOf(cascaded(icon, 'width')),
    );
    looks(button, { 'border-radius': 'var(--radius)' });
    assert.strictEqual(
      lengthOf(
        /inset 0 0 0\s+([^]*\S)\s+var\(--hover-background\)/.exec(
          cascaded(button, 'box-shadow', hovered) ?? '',
        )?.[1],
      ),
      lengthOf(cascaded(button, 'width')) / 2,
    );
  });

  test("centers the app's icon on the names of the tabs, its button's box as tall and as far above the sheet as a tab in the back", () => {
    const bar = rendered(<TabBarShown />);
    const tab = allWithClass(bar, 'tab').find(
      (each) => !each.classes.includes('active'),
    );
    assert.ok(tab);
    looks(withClass(bar, 'menu-button'), {
      'align-self': 'flex-end',
      'align-items': 'center',
      height: cascaded(tab, 'height'),
      padding: undefined,
      'margin-bottom': cascaded(tab, 'margin-bottom'),
    });
  });

  test('shows the worktrees as grey chips rather than tabs, the active one in the selection color, with nothing joining it to the columns', () => {
    const bar = rendered(
      <WorktreeBarShown
        worktrees={[worktree('a'), worktree('b')]}
        active="/a"
      />,
    );
    const [active, other] = allWithClass(bar, 'tab');
    assert.ok(active.classes.includes('active'));
    for (const chip of [active, other]) {
      looks(chip, {
        border: 'none',
        'border-radius': 'var(--radius)',
        'margin-bottom': undefined,
      });
    }
    looks(active, { background: 'var(--selection-background)' });
    for (const pseudoElement of ['::before', '::after']) {
      looks(active, { content: undefined }, { pseudoElement });
    }
    looks(other, { background: 'var(--color-border)' });
    looks(
      withClass(
        rendered(
          <WorktreeBarShown
            worktrees={[{ ...worktree('a'), missing: true }, worktree('b')]}
          />,
        ),
        'tab',
      ),
      { background: 'var(--color-border)' },
      hovered,
    );
    looks(
      allWithClass(rendered(<TabBarShown />), 'tab').find(
        (tab) => !tab.classes.includes('active'),
      ),
      { background: 'transparent' },
    );
    looks(rendered(<Columns className={columnsClass(true, 'a')} />), {
      margin: undefined,
      border: undefined,
      background: undefined,
      'border-radius': undefined,
    });
  });

  test('makes every worktree chip as tall, the active one too, so the row keeps its height when another is opened', () => {
    const [active, ...others] = allWithClass(
      rendered(
        <WorktreeBarShown
          worktrees={[worktree('a'), worktree('b')]}
          active="/a"
        />,
      ),
      'tab',
    );
    assert.ok(active.classes.includes('active'));
    const height = cascaded(active, 'height');
    assert.ok(height);
    for (const tab of [active, ...others]) {
      looks(tab, { height, 'margin-bottom': undefined });
    }
  });

  test('pads the columns from the sheet by a gutter, sharing the one above them with the worktree row and keeping one gutter at the left edge when the commits are hidden, the gap after their empty column', () => {
    looks(rendered(<Columns className={columnsClass(true, 'a')} />), {
      padding: 'var(--gutter-width)',
      'padding-left': undefined,
      'margin-left': undefined,
      gap: 'var(--gutter-width)',
    });
    looks(rendered(<Columns className={columnsClass(false, 'a')} />), {
      'padding-left': '0',
    });
    looks(
      withClass(
        rendered(
          <WorktreeBarShown worktrees={[worktree('a'), worktree('b')]} />,
        ),
        'worktrees',
      ),
      {
        padding: 'var(--gutter-width) var(--gutter-width) 0',
      },
    );
  });

  test('draws the X of a repository tab at full strength without dimming it when shown', () => {
    for (const tab of allWithClass(rendered(<TabBarShown />), 'tab')) {
      looks(withClass(tab, 'tab-close'), {
        opacity: undefined,
        visibility: undefined,
      });
    }
  });

  test('colors the icon of each tool with its own color from the settings, so tabs of different tools for one folder tell apart at a glance', () => {
    const bar = rendered(
      <ShellStore
        value={tabsStore(
          [
            { id: '1', tool: 'git', root: '/a', name: 'a' },
            { id: '2', tool: 'commander', root: '/a', name: 'a' },
            { id: '3', tool: 'terminal', root: '/a', name: 'a' },
          ],
          '1',
        )}
      >
        <TabBar />
      </ShellStore>,
    );
    assert.deepStrictEqual(
      allWithClass(bar, 'tool-icon').map((icon) => cascaded(icon, 'color')),
      [
        'var(--color-git-icon)',
        'var(--color-commander-icon)',
        'var(--color-terminal-icon)',
      ],
    );
    assert.strictEqual(
      cascaded(withClass(bar, 'floppy-label'), 'fill'),
      'var(--color-commander-icon-label)',
    );
    assert.strictEqual(
      cascaded(withClass(bar, 'floppy-lines'), 'fill'),
      'var(--color-commander-icon-accent)',
    );
    assert.strictEqual(
      cascaded(withClass(bar, 'terminal-icon-screen'), 'fill'),
      'var(--color-terminal-icon-screen)',
    );
    assert.strictEqual(
      cascaded(withClass(bar, 'terminal-icon-prompt'), 'fill'),
      'var(--color-terminal-icon-accent)',
    );
  });
});
