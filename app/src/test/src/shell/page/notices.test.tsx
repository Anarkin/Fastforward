import * as assert from 'node:assert';
import { isValidElement } from 'react';
import { renderToStaticMarkup } from 'react-dom/server';
import { suite, test } from 'vitest';
import {
  fading,
  shownFor,
  type Notice,
} from '../../../../shell/page/noticeFading';
import { Notices } from '../../../../shell/page/notices';
import { Card } from '../../../../lib/page/card';
import { noop } from '../../../helpers/fixtures';
import { createShellStore } from '../../../../shell/page/store';
import { withStores, renderedBy } from '../../../helpers/componentFixtures';

const withNotices = (notices: readonly Notice[]) =>
  withStores(<Notices />, { shell: createShellStore(noop, { notices }) });

const notice = (id: number, message = `notice ${id}`): Notice => ({
  id,
  level: 'error',
  message,
  shownAt: 0,
});

const info = (id: number, shownAt: number): Notice => ({
  ...notice(id),
  level: 'info',
  shownAt,
});

const shownOfLength = (level: Notice['level'], length: number) =>
  shownFor({ ...notice(1, 'x'.repeat(length)), level });

suite('Notices', () => {
  test('sets the names a notice gives apart in monospace, in place of quotes, and counts them as their quoted text in the time it is shown for', () => {
    const named: Notice = {
      ...notice(1),
      message: ['Pushed ', { name: 'main' }, ' to ', { name: 'origin/main' }],
    };
    assert.match(
      renderToStaticMarkup(withNotices([named])),
      /<span class="card-message">Pushed <code class="name"><span>main<\/span><\/code> to <code class="name"><span>origin\/<\/span><span>main<\/span><\/code><\/span>/,
    );
    assert.strictEqual(
      shownFor(named),
      shownFor({ ...named, message: 'Pushed "main" to "origin/main"' }),
    );
  });

  test('stays as long as the settings say, a notice between their least and their most by its length, an error three times as long between those of errors', () => {
    const times = {
      least: 1000,
      most: 3000,
      errorLeast: 5000,
      errorMost: 8000,
    };
    const lasting = (level: Notice['level'], length: number) =>
      shownFor({ level, message: 'x'.repeat(length) }, times);
    assert.deepStrictEqual(
      [
        lasting('info', 0),
        lasting('info', 1000),
        lasting('error', 0),
        lasting('error', 1000),
      ],
      [1000, 3000, 5000, 8000],
    );
    assert.deepStrictEqual(fading([info(1, 0)], 400, times), [
      { id: 1, after: shownFor(info(1, 0), times) - 400 },
    ]);
  });

  test('shows the newest notice last, nearest the corner it stacks in', () => {
    const html = renderToStaticMarkup(withNotices([notice(1), notice(2)]));
    assert.ok(html.indexOf('notice 1') < html.indexOf('notice 2'));
  });

  test('renders error and information notices with their classes and no leading icon', () => {
    const html = renderToStaticMarkup(
      withNotices([notice(1), { ...notice(2, 'fyi'), level: 'info' }]),
    );
    assert.match(html, /class="card notice error"[^>]*><span[^>]*>notice 1</);
    assert.match(html, /class="card notice info"[^>]*><span[^>]*>fyi</);
    assert.doesNotMatch(html, /error-icon/);
  });

  test('dismisses a notice by its close button, which takes no focus, as it goes and would leave the keys with nothing', () => {
    const shell = createShellStore(noop, {
      notices: [notice(1), notice(2)],
    });
    const drawn = renderedBy(Notices, {}, { shell });
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(drawn));
    const older = drawn.props.children[0];
    assert.ok(isValidElement<React.ComponentProps<typeof Card>>(older));
    const card = Card(older.props);
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(card));
    const close = card.props.children[1];
    assert.ok(
      isValidElement<{
        onClick: () => void;
        onMouseDown: (event: { preventDefault: () => void }) => void;
      }>(close),
    );
    let prevented = 0;
    close.props.onMouseDown({ preventDefault: () => prevented++ });
    assert.strictEqual(prevented, 1);
    close.props.onClick();
    assert.deepStrictEqual(
      shell.getState().notices.map((left) => left.id),
      [2],
    );
  });

  test('shows information for 6 seconds and 40 milliseconds more for each character, up to 15 seconds, and an error three times as long, 20 to 45 seconds, as long as a message takes to read', () => {
    assert.deepStrictEqual(
      [0, 50, 225, 1000].map((length) => shownOfLength('info', length)),
      [6000, 8000, 15000, 15000],
    );
    assert.deepStrictEqual(
      [0, 50, 150, 1000].map((length) => shownOfLength('error', length)),
      [20000, 24000, 36000, 45000],
    );
  });

  test('fades every notice, errors too, its own time after it came, whatever came since', () => {
    const short = info(2, 6000);
    assert.deepStrictEqual(fading([info(1, 1000), short, notice(3)], 7000), [
      { id: 1, after: shownFor(info(1, 0)) - 6000 },
      { id: 2, after: shownFor(short) - 1000 },
      { id: 3, after: shownFor(notice(3)) - 7000 },
    ]);
    assert.deepStrictEqual(fading([info(1, 0)], 60_000), [{ id: 1, after: 0 }]);
  });

  test('holds a notice the pointer is over, giving it its whole time again once the pointer leaves it', () => {
    const shell = createShellStore(noop, { notices: [info(1, 0)] });
    const drawn = renderedBy(Notices, {}, { shell });
    assert.ok(isValidElement<{ children: React.ReactElement[] }>(drawn));
    const [shown] = drawn.props.children;
    assert.ok(
      isValidElement<{ onMouseEnter: () => void; onMouseLeave: () => void }>(
        shown,
      ),
    );
    const before = performance.now();
    shown.props.onMouseEnter();
    shown.props.onMouseLeave();
    const [restarted] = shell.getState().notices;
    assert.ok(restarted !== undefined && restarted.shownAt >= before);
  });

  test('keeps its live region, empty, while it shows no notice, as a screen reader announces nothing a region comes with', () => {
    assert.strictEqual(
      renderToStaticMarkup(withNotices([])),
      '<div class="notices" role="status"></div>',
    );
  });
});
