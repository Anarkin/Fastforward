import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { rendered, withClass } from '../../../../helpers/markup';
import { cascaded } from '../../../../helpers/cascade';
import { looks } from '../../../shell/page/stylesheetFixtures';

suite('Compared versions', () => {
  test('puts the versions of an inline diff in the flow of its bar rather than centered over it, so they never cover what the bar says', () => {
    looks(rendered(<div className="compare-versions" />), {
      position: 'static',
      flex: 'none',
      gap: 'var(--bar-space)',
    });
  });

  test('puts the versions of an inline diff first in its bar after what it says, before its buttons and its zoom, so the two files compared lead what can be changed about them', () => {
    const bar = rendered(
      <div className="columns bars-below">
        <section className="column">
          <header className="column-title">
            <div className="toolbar column-start" />
            <div className="compare-versions" />
            <span className="column-status" />
            <div className="toolbar column-actions" />
          </header>
        </section>
      </div>,
    );
    const orderOf = (className: string) =>
      Number(cascaded(withClass(bar, className), 'order') ?? '0');
    const order = [
      'column-status',
      'compare-versions',
      'column-start',
      'column-actions',
    ]
      .map((className) => ({ className, order: orderOf(className) }))
      .toSorted((a, b) => a.order - b.order)
      .map(({ className }) => className);
    assert.deepStrictEqual(order, [
      'column-status',
      'compare-versions',
      'column-start',
      'column-actions',
    ]);
  });
});
