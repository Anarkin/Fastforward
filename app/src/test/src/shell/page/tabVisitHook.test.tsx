import * as assert from 'node:assert';
import { useRef } from 'react';
import { suite, test, vi } from 'vitest';
import type { StripPlace } from '../../../../shell/shared/protocol';
import { useStripReport } from '../../../../shell/page/tabVisit';
import { mounted } from '../../../helpers/mounted';

function StripReporter({
  report,
}: {
  readonly report: (strip: StripPlace) => void;
}) {
  const bar = useRef<HTMLDivElement>(null);
  const list = useRef<HTMLDivElement>(null);
  const strip = useRef<HTMLDivElement>(null);
  useStripReport(bar, list, strip, report);
  return (
    <div ref={bar} id="bar">
      <div ref={list} id="list">
        <div ref={strip} id="strip" style={{ paddingLeft: '6px' }}>
          <div role="tab" id="first-tab">
            one
          </div>
        </div>
      </div>
    </div>
  );
}

suite('Tab strip reporting', () => {
  test('reports firstTabLeft from the strip origin rather than a transformed or scrolled first tab', async () => {
    const reported: StripPlace[] = [];
    vi.stubGlobal(
      'ResizeObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    vi.stubGlobal(
      'MutationObserver',
      class {
        observe() {}
        disconnect() {}
      },
    );
    try {
      await mounted(
        <StripReporter report={(strip) => reported.push(strip)} />,
        (main, window) => {
          const bar = main.querySelector('#bar');
          const list = main.querySelector('#list');
          const strip = main.querySelector('#strip');
          const tab = main.querySelector('#first-tab');
          assert.ok(bar && list && strip && tab);
          Reflect.set(bar, 'getBoundingClientRect', () => ({
            left: 0,
            right: 600,
            top: 0,
            bottom: 40,
          }));
          Reflect.set(list, 'getBoundingClientRect', () => ({
            left: 40,
            right: 520,
            top: 0,
            bottom: 40,
          }));
          Reflect.set(strip, 'getBoundingClientRect', () => ({
            left: 40,
            right: 520,
            top: 0,
            bottom: 40,
          }));
          Reflect.set(tab, 'getBoundingClientRect', () => ({
            left: 240,
            top: 4,
          }));
          reported.length = 0;
          window.dispatchEvent(new window.Event('resize'));
        },
      );
    } finally {
      vi.unstubAllGlobals();
    }
    assert.strictEqual(reported.at(-1)?.firstTabLeft, 46);
  });
});
