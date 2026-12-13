import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { suite, test } from 'vitest';
import { moveBetweenButtons } from '../../../../lib/page/dialogButtons';
import { setTabbing, watchTabbing } from '../../../../lib/page/tabbing';

suite('Tabbing focus ring gate', () => {
  test('sets data-tabbing only on keyboard tab or arrow button navigation and clears it on pointer press or modal open reset', () => {
    const dom = new JSDOM(
      '<!doctype html><body><div class="confirm-buttons"><button id="cancel">Cancel</button><button id="ok">Ok</button></div></body>',
    );
    const { document } = dom.window;
    const bar = document.querySelector<HTMLElement>('.confirm-buttons');
    const cancel = document.querySelector<HTMLButtonElement>('#cancel');
    const ok = document.querySelector<HTMLButtonElement>('#ok');
    assert.ok(bar && cancel && ok);

    const stop = watchTabbing(document);
    assert.strictEqual(
      document.documentElement.hasAttribute('data-tabbing'),
      false,
    );

    ok.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Enter', bubbles: true }),
    );
    assert.strictEqual(
      document.documentElement.hasAttribute('data-tabbing'),
      false,
    );

    ok.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    assert.strictEqual(
      document.documentElement.hasAttribute('data-tabbing'),
      true,
    );

    ok.dispatchEvent(new dom.window.Event('pointerdown', { bubbles: true }));
    assert.strictEqual(
      document.documentElement.hasAttribute('data-tabbing'),
      false,
    );

    ok.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', {
        key: 'Tab',
        shiftKey: true,
        bubbles: true,
      }),
    );
    assert.strictEqual(
      document.documentElement.hasAttribute('data-tabbing'),
      true,
    );

    setTabbing(document, false);
    assert.strictEqual(
      document.documentElement.hasAttribute('data-tabbing'),
      false,
    );

    bar.addEventListener('keydown', (event) =>
      moveBetweenButtons({
        key: event.key,
        ctrlKey: event.ctrlKey,
        metaKey: event.metaKey,
        altKey: event.altKey,
        shiftKey: event.shiftKey,
        target: event.target,
        currentTarget: bar,
        preventDefault: () => event.preventDefault(),
      }),
    );
    cancel.focus();
    cancel.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', {
        key: 'ArrowRight',
        bubbles: true,
      }),
    );
    assert.strictEqual(document.activeElement, ok);
    assert.strictEqual(
      document.documentElement.hasAttribute('data-tabbing'),
      true,
    );

    setTabbing(document, false);
    stop();
    ok.dispatchEvent(
      new dom.window.KeyboardEvent('keydown', { key: 'Tab', bubbles: true }),
    );
    assert.strictEqual(
      document.documentElement.hasAttribute('data-tabbing'),
      false,
    );
  });
});
