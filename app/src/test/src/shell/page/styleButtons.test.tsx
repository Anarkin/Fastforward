import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { Column } from '../../../../lib/page/column';
import { cascaded } from '../../../helpers/cascade';
import {
  AboutPopupShown,
  MenuButtonShown,
  NoticesShown,
  ShortcutsPopupShown,
  TabBarIn,
  TabBarShown,
} from '../../../helpers/styleFixtures';
import { popupOf } from '../../../helpers/styleMarkup';
import {
  noop,
  looks,
  looksAlike,
  bodyVariable,
  halved,
  deviceRounded,
  hovered,
} from './stylesheetFixtures';
import { emptyTabView } from '../../../../tools/git/page/shownTab';
import { SoloButton } from '../../../../tools/git/page/soloButton';
import { createGitStore, GitStore } from '../../../../tools/git/page/store';
import { renderedBy } from '../../../helpers/componentFixtures';
import { allWithClass, rendered, withClass } from '../../../helpers/markup';
import { DiffOptionsShown } from '../../../helpers/styleDiffFixtures';
import { NavButtonsShown } from '../../../helpers/styleHistoryFixtures';

function SoloButtonShown({
  solo,
  applying,
}: {
  readonly solo: boolean;
  readonly applying: boolean;
}) {
  return (
    <GitStore
      value={createGitStore(noop, {
        solo,
        tab: { ...emptyTabView, applyingSolo: applying },
      })}
    >
      <SoloButton />
    </GitStore>
  );
}

suite('Style', () => {
  test('sizes every button of a bar by the row height, one with a word as wide as its word, every field and search box one row tall too, and spaces every group of buttons by one gap, each a whole number of screen pixels, so no gap is drawn wider than another at 125%', () => {
    assert.strictEqual(bodyVariable('button-size'), 'var(--row-line-height)');
    assert.strictEqual(bodyVariable('field-height'), 'var(--row-line-height)');
    assert.strictEqual(bodyVariable('search-height'), 'var(--field-height)');
    assert.strictEqual(deviceRounded('bar-space'), 4);
    assert.strictEqual(deviceRounded('arrowed-button-width'), 44);
    const nav = rendered(<NavButtonsShown autoFetch autoFetchMinutes={5} />);
    const options = rendered(<DiffOptionsShown />);
    for (const group of [
      withClass(nav, 'toolbar'),
      withClass(nav, 'pin-pair'),
      ...allWithClass(options, 'toolbar'),
      withClass(
        rendered(
          renderedBy(Column, {
            actions: <span />,
            children: null,
          }),
        ),
        'column-actions',
      ),
    ]) {
      looks(group, { gap: 'var(--bar-space)' });
    }
    const buttons = [
      ...allWithClass(nav, 'nav-button'),
      ...allWithClass(options, 'nav-button'),
    ].filter((button) => !button.classes.includes('chip'));
    assert.ok(buttons.length >= 8);
    for (const button of buttons) {
      looks(button, {
        width: button.classes.includes('worded')
          ? 'auto'
          : 'var(--button-size)',
        height: 'var(--button-size)',
        'line-height': 'var(--row-line-height)',
      });
    }
  });

  test('shades a button of a bar on hover over whatever fill it has, so an active toggle changes too, by an inset shadow half its height deep, which fills a button with a word however wide', () => {
    const pinned = rendered(<NavButtonsShown autoFetch autoFetchMinutes={5} />);
    const enabled = [
      pinned,
      rendered(<DiffOptionsShown ignoreWhitespace={false} />),
    ].flatMap((root) =>
      allWithClass(root, 'nav-button').filter(
        (button) =>
          !button.attributes.has('disabled') &&
          !button.classes.includes('chip'),
      ),
    );
    const filled = enabled.filter((button) =>
      button.classes.includes('active'),
    );
    assert.strictEqual(filled.length, 3);
    for (const button of enabled) {
      const half = halved(cascaded(button, 'height'));
      looks(button, { 'border-radius': 'var(--radius)' });
      looks(
        button,
        { 'box-shadow': `inset 0 0 0 ${half} var(--hover-background)` },
        hovered,
      );
    }
    for (const button of filled) {
      looksAlike(button, ['background'], hovered);
    }
    const disabled = allWithClass(
      rendered(<NavButtonsShown autoFetchMinutes={0} />),
      'nav-button',
    ).find((button) => button.attributes.has('disabled'));
    assert.ok(disabled);
    looks(disabled, { 'box-shadow': undefined }, hovered);
  });

  test("fills every button of a bar in the border color, but in the color of the tab bar or a popup's title it sits on, showing no circle there, tinting the button of an open menu, the + one too, over its fill and ringing a button's dot in it", () => {
    assert.strictEqual(
      bodyVariable('button-background'),
      'var(--color-border)',
    );
    looks(withClass(rendered(<TabBarShown />), 'tabs'), {
      background: 'var(--color-background)',
      '--button-background': 'var(--color-background)',
    });
    for (const popup of [
      popupOf(<ShortcutsPopupShown />),
      popupOf(<AboutPopupShown />),
    ]) {
      looks(withClass(popup, 'shortcuts-popup'), {
        background: 'var(--color-background)',
      });
      looks(withClass(popup, 'shortcuts-title'), {
        '--button-background': 'var(--color-background)',
      });
    }
    const diff = rendered(<DiffOptionsShown />);
    for (const button of [
      ...allWithClass(rendered(<NavButtonsShown />), 'nav-button'),
      ...allWithClass(diff, 'nav-button').filter(
        (option) => !option.classes.includes('active'),
      ),
      withClass(rendered(<MenuButtonShown />), 'nav-button'),
      withClass(popupOf(<ShortcutsPopupShown />), 'nav-button'),
    ]) {
      assert.ok(!button.classes.includes('active'));
      looks(button, { background: 'var(--button-background)' });
    }
    for (const open of [
      rendered(<button className="nav-button menu-button-trigger open" />),
      withClass(rendered(<TabBarIn maximized={false} adding />), 'tab-add'),
    ]) {
      looks(open, {
        background:
          'linear-gradient(var(--hover-background), var(--hover-background)), var(--button-background)',
      });
    }
    assert.match(
      cascaded(
        withClass(rendered(<MenuButtonShown marked />), 'menu-mark'),
        'box-shadow',
      ) ?? '',
      /^0 0 0 \S+ var\(--button-background\)$/,
    );
  });

  test('tints a hovered button like a hovered row, and a switched-on toggle as strongly as a selection, both see-through', () => {
    assert.strictEqual(
      bodyVariable('toggle-on-background'),
      'color-mix( in srgb, var(--color-focus) var(--color-focus-selected), transparent )',
    );
    for (const button of [
      withClass(rendered(<TabBarShown />), 'tab-close'),
      withClass(rendered(<NoticesShown />), 'card-close'),
    ]) {
      looks(button, { background: 'var(--hover-background)' }, hovered);
    }
    looks(rendered(<SoloButtonShown solo applying={false} />), {
      background: 'var(--toggle-on-background)',
    });
  });

  test('dims a running button as a disabled one, its word not spinning as an icon did', () => {
    for (const button of [
      withClass(rendered(<NavButtonsShown fetching />), 'running'),
      withClass(rendered(<SoloButtonShown solo={false} applying />), 'running'),
    ]) {
      assert.ok(button?.attributes.has('disabled'));
      looks(button, { opacity: 'var(--muted-opacity)' });
    }
  });

  test('marks the fetch button in the warning color while stale and the error color when failed, as a dot beside its word', () => {
    const stale = rendered(
      <NavButtonsShown
        lastFetch={{ succeeded: 0 }}
        autoFetch
        autoFetchMinutes={1}
      />,
    );
    const failed = rendered(<NavButtonsShown lastFetch={{ failed: 0 }} />);
    for (const [root, color] of [
      [stale, 'warning'],
      [failed, 'error'],
    ] as const) {
      const mark = withClass(root, 'fetch-mark');
      looks(mark, {
        width: '7px',
        height: '7px',
        'border-radius': '50%',
        background: `var(--color-${color}-foreground)`,
      });
      looks(mark?.parent, { gap: 'var(--bar-space)' });
    }
  });

  test('marks the menu button in the focus color while an update waits, using the same status dot as the fetch button', () => {
    const mark = withClass(rendered(<MenuButtonShown marked />), 'menu-mark');
    const fetchMark = withClass(
      rendered(<NavButtonsShown lastFetch={{ failed: 0 }} />),
      'fetch-mark',
    );
    looks(mark, {
      position: 'absolute',
      width: cascaded(fetchMark, 'width'),
      height: cascaded(fetchMark, 'height'),
      'border-radius': cascaded(fetchMark, 'border-radius'),
      background: 'var(--color-focus)',
    });
    looks(mark?.parent, { position: 'relative' });
    assert.deepStrictEqual(
      allWithClass(rendered(<MenuButtonShown />), 'menu-mark'),
      [],
    );
  });
});
