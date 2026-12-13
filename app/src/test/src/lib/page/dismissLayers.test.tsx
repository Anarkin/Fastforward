import * as assert from 'node:assert';
import { act, useRef, useState } from 'react';
import { suite, test } from 'vitest';
import { useDismiss } from '../../../../lib/page/dismiss';
import { mounted } from '../../../helpers/mounted';

function Popup({ name, closed }: { name: string; closed: string[] }) {
  const popup = useRef<HTMLDivElement>(null);
  useDismiss(popup, () => closed.push(name), { byKeyOnly: true });
  return <div ref={popup}>{name}</div>;
}

function Lower({ closed }: { closed: string[] }) {
  const [drawn, setDrawn] = useState(0);
  return (
    <>
      <button onClick={() => setDrawn(drawn + 1)}>{drawn}</button>
      <Popup name="lower" closed={closed} />
    </>
  );
}

suite('Dismissing popups that draw again', () => {
  test('leaves Escape to the popup opened last when the one under it draws again, as that closed the one underneath', async () => {
    const closed: string[] = [];
    await mounted(
      <>
        <Lower closed={closed} />
        <Popup name="upper" closed={closed} />
      </>,
      (main, window) => {
        const redraw = main.querySelector('button');
        assert.ok(redraw);
        act(() => redraw.click());
        window.dispatchEvent(
          new window.KeyboardEvent('keydown', {
            key: 'Escape',
            code: 'Escape',
            bubbles: true,
            cancelable: true,
          }),
        );
      },
    );
    assert.deepStrictEqual(closed, ['upper']);
  });
});
