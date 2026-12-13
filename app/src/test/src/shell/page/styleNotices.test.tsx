import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { cascaded, matchingRules } from '../../../helpers/cascade';
import { ContextMenuShown, NoticesShown } from '../../../helpers/styleFixtures';
import { columnTitle } from '../../../helpers/styleMarkup';
import { looks, bodyVariable, lengthOf, paddingOf } from './stylesheetFixtures';
import { defaultSettings } from '../../../helpers/fixtures';
import { allWithClass, rendered, withClass } from '../../../helpers/markup';
import { CellGridProbe } from '../../../../shell/page/cellGridProbe';
import { CommitColumn } from '../../../helpers/styleHistoryFixtures';

suite('Style', () => {
  test('keeps the notices within the window, scrolling a long message within its notice, so a checkout listing hundreds of files leaves its close button in reach', () => {
    const shown = rendered(<NoticesShown />);
    looks(withClass(shown, 'notices'), {
      'box-sizing': 'border-box',
      'overflow-y': 'auto',
    });
    const message = withClass(shown, 'card-message');
    looks(message, { 'overflow-y': 'auto' });
    assert.ok(cascaded(message, 'max-height'));
  });

  test('draws a notice as a tooltip is drawn, with the corners of a context menu, on a ground of its own in the theme, the gray of the row of a path unless set, edged as every popup is, its lines a row line height tall, its message spaced by the bar space from its left, with no room above or below it', () => {
    const menu = rendered(<ContextMenuShown />);
    for (const level of ['info', 'error']) {
      const shown = rendered(<NoticesShown level={level} />);
      looks(
        withClass(shown, 'notice'),
        Object.fromEntries(
          ['border-radius'].map((property) => [
            property,
            cascaded(menu, property),
          ]),
        ),
      );
      looks(withClass(shown, 'notice'), {
        background: 'var(--color-notice-background)',
        border: undefined,
        'box-shadow': 'var(--popup-shadow)',
        'line-height': 'var(--card-line)',
        padding:
          'var(--card-edge) var(--card-edge) var(--card-edge) calc(var(--card-edge) + var(--bar-space))',
      });
      looks(withClass(shown, 'card-message'), { padding: '0' });
    }
    const { light, dark } = defaultSettings().colors;
    assert.deepStrictEqual(
      [light['notice-background'], dark['notice-background']],
      [light.border, dark.border],
    );
  });

  test("makes a notice's close button and its icon of an error a line square, as tall as the lines of its message, so they stand on its first line", () => {
    const shown = rendered(<NoticesShown />);
    looks(withClass(shown, 'card-close'), {
      width: 'var(--card-line)',
      height: 'var(--card-line)',
      margin: '0',
    });
    looks(withClass(shown, 'error-icon'), {
      height: 'var(--card-line)',
      margin: '0',
    });
  });

  test('puts the notices in the bottom right corner, below the row of tabs and above the bars below the views, or above the bottom of the window when it has no tab, so they hide no button and nothing being worked on in the middle', () => {
    looks(withClass(rendered(<NoticesShown />), 'notices'), {
      position: 'fixed',
      top: 'anchor(--tool-area top, 0px)',
      bottom:
        'calc( anchor(--notices top, 0px) + var(--notices-gap) - var(--notices-shadow) )',
      left: '0',
      right:
        'calc( anchor(--notices right, var(--gutter-width)) + var(--bar-space) - var(--notices-side-shadow) )',
      'flex-direction': 'column',
      'justify-content': 'safe flex-end',
      'align-items': 'flex-end',
    });
    looks(withClass(rendered(<NoticesShown />), 'notice'), {
      'box-sizing': 'border-box',
    });
    assert.ok(
      cascaded(withClass(rendered(<NoticesShown />), 'notice'), 'max-width'),
    );
    looks(columnTitle(<CommitColumn autoFetchMinutes={0} />), {
      'anchor-name': '--notices',
    });
  });

  test('keeps the bar of the hidden probe of the cells from being the one the notices stand above, as it comes after those of the tools and is there with no tab too', () => {
    looks(
      withClass(
        rendered(<CellGridProbe onGrid={() => undefined} />),
        'cell-grid-probe',
      ),
      { 'anchor-scope': '--notices' },
    );
  });

  test('pads the notices for the shadow of a popup, which their scrolling would clip, below them too, where it reaches over the bars, keeping them a gutter plus bar space above those or the bottom of the window', () => {
    const shadows = [
      ...(bodyVariable('popup-drop') ?? '').matchAll(
        /(?<!inset )0 (\d+)px (\d+)px rgba/g,
      ),
    ].map(([, y, blur]) => ({ y: Number(y), blur: Number(blur) }));
    assert.ok(shadows.length > 0);
    const container = withClass(rendered(<NoticesShown />), 'notices');
    assert.ok(container);
    const padding = paddingOf(container);
    assert.ok(
      Number.parseInt(padding.top) >=
        Math.max(...shadows.map((s) => s.blur - s.y)),
    );
    const sideShadow = lengthOf(cascaded(container, '--notices-side-shadow'));
    assert.strictEqual(padding.left, 'var(--notices-side-shadow)');
    assert.strictEqual(padding.right, 'var(--notices-side-shadow)');
    assert.ok(sideShadow >= Math.max(...shadows.map((s) => s.blur)));
    looks(container, {
      '--notices-gap': 'calc(var(--gutter-width) + var(--bar-space))',
      '--notices-shadow': `${Math.max(...shadows.map((s) => s.blur + s.y))}px`,
    });
    assert.strictEqual(padding.bottom, 'var(--notices-shadow)');
  });

  test('draws an error notice like any other notice but for an icon of an error in the error color before its message, the message in the color of any text, as red text on the background of a notice was hard to read', () => {
    assert.deepStrictEqual(
      matchingRules(withClass(rendered(<NoticesShown />), 'notice')).map(
        (rule) => rule.selector,
      ),
      ['.card', '.card.notice'],
    );
    for (const level of ['info', 'error']) {
      looks(
        withClass(rendered(<NoticesShown level={level} />), 'card-message'),
        { color: undefined },
      );
    }
    looks(withClass(rendered(<NoticesShown />), 'error-icon'), {
      flex: 'none',
      color: 'var(--color-error-foreground)',
    });
    assert.deepStrictEqual(
      allWithClass(rendered(<NoticesShown level="info" />), 'error-icon'),
      [],
    );
  });
});
