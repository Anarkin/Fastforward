import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import type { Root } from 'react-dom/client';
import { suite, test } from 'vitest';
import type { SizerBridge } from '../../../../../tools/sizer/page/bridge';
import { createOverlayStore } from '../../../../../tools/sizer/page/store';
import { OverlayView } from '../../../../../tools/sizer/page/view';
import type {
  HostToSizer,
  SizerToHost,
} from '../../../../../tools/sizer/shared/protocol';

async function withMountedView(
  run: (ctx: {
    readonly dom: JSDOM;
    readonly sent: SizerToHost[];
    readonly emit: (message: HostToSizer) => Promise<void>;
  }) => Promise<void>,
): Promise<void> {
  const dom = new JSDOM(
    '<!doctype html><html><body><main></main></body></html>',
  );
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  let root: Root | undefined;
  try {
    const { createRoot } = await import('react-dom/client');
    const host = dom.window.document.querySelector('main');
    assert.ok(host !== null);
    root = createRoot(host);
    const sent: SizerToHost[] = [];
    let listener: ((message: HostToSizer) => void) | undefined;
    const bridge: SizerBridge = {
      platform: 'win32',
      post: (message) => sent.push(message),
      listen: (handler) => {
        listener = handler;
        return () => {
          listener = undefined;
        };
      },
    };
    const store = createOverlayStore();
    await act(async () => {
      root?.render(<OverlayView store={store} bridge={bridge} />);
    });
    await run({
      dom,
      sent,
      emit: async (message) => {
        await act(async () => {
          listener?.(message);
        });
      },
    });
  } finally {
    await act(async () => {
      root?.unmount();
    });
    dom.window.close();
    for (const [name, value] of Object.entries(saved)) {
      if (value === undefined) {
        Reflect.deleteProperty(globalThis, name);
      } else {
        Reflect.set(globalThis, name, value);
      }
    }
  }
}

suite('Sizer OverlayView', () => {
  test('renders dual physical and DPI-scaled dimensions in popup and selects presets by digit key', async () => {
    await withMountedView(async ({ dom, sent, emit }) => {
      assert.deepStrictEqual(sent, [{ type: 'ready' }]);

      await emit({
        type: 'popup',
        data: {
          targetTitle: 'Browser',
          physical: { width: 1600, height: 900 },
          logical: { width: 1280, height: 720 },
          scaleFactor: 1.25,
          unit: 'physical',
          presets: [
            {
              index: 0,
              physical: { width: 800, height: 600 },
              logical: { width: 640, height: 480 },
              fitsWorkArea: true,
            },
            {
              index: 1,
              physical: { width: 1600, height: 900 },
              logical: { width: 1280, height: 720 },
              fitsWorkArea: false,
            },
            {
              index: 9,
              physical: { width: 3840, height: 2160 },
              logical: { width: 3072, height: 1728 },
              fitsWorkArea: false,
            },
          ],
        },
      });

      assert.strictEqual(
        dom.window.document.querySelector('.sizer-target-title')?.textContent,
        'Browser',
      );
      assert.strictEqual(
        dom.window.document.querySelector('.sizer-current')?.textContent,
        '1600 × 900 px · 1280 × 720 (125%)',
      );
      assert.strictEqual(
        dom.window.document.querySelector('.sizer-current .sizer-dim'),
        null,
      );
      const items = dom.window.document.querySelectorAll('.menu-item');
      assert.strictEqual(items.length, 5);
      assert.strictEqual(
        items[0]?.querySelector('.menu-detail')?.textContent,
        '1',
      );
      assert.deepStrictEqual(
        [...(items[0]?.querySelectorAll('.sizer-dim') ?? [])].map(
          (node) => node.textContent,
        ),
        ['800', '600', '640', '480'],
      );
      assert.strictEqual(items[0]?.querySelector('.menu-note'), null);
      assert.strictEqual(
        items[1]?.querySelector('.menu-detail')?.textContent,
        '2',
      );
      assert.strictEqual(
        items[1]?.querySelector('.menu-note')?.textContent,
        'Larger than display',
      );
      assert.strictEqual(items[1]?.lastElementChild?.className, 'menu-note');
      assert.ok(
        items[1]?.textContent?.includes('1600 × 900 px · 1280 × 720 (125%)'),
      );
      assert.ok(
        items[2]?.querySelector('.menu-detail')?.classList.contains('blank'),
      );
      assert.strictEqual(
        items[2]?.querySelector('.menu-note')?.textContent,
        'Larger than display',
      );
      assert.strictEqual(items[3]?.getAttribute('role'), 'menuitemcheckbox');
      assert.strictEqual(items[3]?.getAttribute('aria-checked'), 'true');
      assert.strictEqual(
        items[3]?.querySelector('.menu-check')?.textContent,
        '✓',
      );
      assert.ok(items[3]?.textContent?.includes('Physical'));
      assert.strictEqual(items[4]?.getAttribute('role'), 'menuitemcheckbox');
      assert.strictEqual(items[4]?.getAttribute('aria-checked'), 'false');
      assert.strictEqual(
        items[4]?.querySelector('.menu-check')?.textContent,
        '',
      );
      assert.ok(items[4]?.textContent?.includes('Logical'));

      await act(async () => {
        dom.window.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', { key: '2', bubbles: true }),
        );
      });
      assert.ok(
        sent.some(
          (message) => message.type === 'choose' && message.index === 1,
        ),
      );
    });
  });

  test('switches unit from the popup menu in place without closing or stealing focus', async () => {
    await withMountedView(async ({ dom, sent, emit }) => {
      await emit({
        type: 'popup',
        data: {
          targetTitle: 'Browser',
          physical: { width: 1600, height: 900 },
          logical: { width: 1280, height: 720 },
          scaleFactor: 1.25,
          unit: 'physical',
          presets: [
            {
              index: 0,
              physical: { width: 800, height: 600 },
              logical: { width: 640, height: 480 },
              fitsWorkArea: true,
            },
          ],
        },
      });

      const physical = dom.window.document.querySelectorAll<HTMLButtonElement>(
        '.menu-item[role="menuitemcheckbox"]',
      )[0];
      const logical = dom.window.document.querySelectorAll<HTMLButtonElement>(
        '.menu-item[role="menuitemcheckbox"]',
      )[1];
      assert.ok(physical !== undefined && logical !== undefined);

      await act(async () => {
        physical.click();
      });
      assert.strictEqual(
        sent.some((message) => message.type === 'setUnit'),
        false,
      );

      await act(async () => {
        logical.focus();
        logical.click();
      });
      assert.deepStrictEqual(
        sent.filter((message) => message.type === 'setUnit'),
        [{ type: 'setUnit', unit: 'logical' }],
      );
      assert.ok(dom.window.document.querySelector('.sizer-popup') !== null);

      await emit({
        type: 'popup',
        data: {
          targetTitle: 'Browser',
          physical: { width: 1600, height: 900 },
          logical: { width: 1280, height: 720 },
          scaleFactor: 1.25,
          unit: 'logical',
          presets: [
            {
              index: 0,
              physical: { width: 1000, height: 750 },
              logical: { width: 800, height: 600 },
              fitsWorkArea: true,
            },
          ],
        },
      });

      assert.strictEqual(dom.window.document.activeElement, logical);
      assert.strictEqual(physical.getAttribute('aria-checked'), 'false');
      assert.strictEqual(logical.getAttribute('aria-checked'), 'true');
      assert.strictEqual(
        logical.querySelector('.menu-check')?.textContent,
        '✓',
      );
      const preset = dom.window.document.querySelector('.menu-item');
      assert.strictEqual(
        preset?.querySelector('.sizer-dims')?.textContent,
        '1000 × 750 px · 800 × 600 (125%)',
      );
      assert.deepStrictEqual(
        [...(preset?.querySelectorAll('.sizer-dim') ?? [])].map(
          (node) => node.textContent,
        ),
        ['1000', '750', '800', '600'],
      );

      await emit({
        type: 'popup',
        data: {
          targetTitle: 'Browser',
          physical: { width: 1280, height: 720 },
          logical: { width: 1280, height: 720 },
          scaleFactor: 1,
          unit: 'physical',
          presets: [
            {
              index: 0,
              physical: { width: 800, height: 600 },
              logical: { width: 800, height: 600 },
              fitsWorkArea: true,
            },
          ],
        },
      });
      const unscaled = dom.window.document.querySelector('.menu-item');
      assert.strictEqual(
        unscaled?.querySelector('.sizer-dims')?.textContent,
        '800 × 600 px',
      );
      assert.deepStrictEqual(
        [...(unscaled?.querySelectorAll('.sizer-dim') ?? [])].map(
          (node) => node.textContent,
        ),
        ['800', '600'],
      );
    });
  });

  test('renders unscaled and scaled live resize pill and cancels popup on Escape', async () => {
    await withMountedView(async ({ dom, sent, emit }) => {
      await emit({
        type: 'pill',
        data: {
          physical: { width: 1280, height: 720 },
          logical: { width: 1280, height: 720 },
          scaleFactor: 1,
        },
      });
      assert.strictEqual(
        dom.window.document.querySelector('.sizer-pill')?.textContent,
        '1280 × 720 px',
      );

      await emit({
        type: 'pill',
        data: {
          physical: { width: 2560, height: 1440 },
          logical: { width: 1280, height: 720 },
          scaleFactor: 2,
        },
      });
      assert.strictEqual(
        dom.window.document.querySelector('.sizer-pill')?.textContent,
        '2560 × 1440 px · 1280 × 720 (200%)',
      );

      await emit({
        type: 'popup',
        data: {
          targetTitle: '',
          physical: { width: 1280, height: 720 },
          logical: { width: 1280, height: 720 },
          scaleFactor: 1,
          unit: 'physical',
          presets: [],
        },
      });
      assert.ok(dom.window.document.querySelector('.sizer-empty') !== null);
      assert.strictEqual(
        dom.window.document.querySelectorAll(
          '.menu-item[role="menuitemcheckbox"]',
        ).length,
        2,
      );
      await act(async () => {
        dom.window.dispatchEvent(
          new dom.window.KeyboardEvent('keydown', {
            key: 'Escape',
            bubbles: true,
          }),
        );
      });
      assert.ok(sent.some((message) => message.type === 'cancel'));
    });
  });
});
