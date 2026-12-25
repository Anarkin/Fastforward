import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { act } from 'react';
import { suite, test, vi } from 'vitest';
import type { TabInfo, ToHost } from '../../../../shell/shared/protocol';
import type { ToolId } from '../../../../shell/shared/tools';
import { createShellStore, ShellStore } from '../../../../shell/page/store';
import {
  TaskbarBadge,
  type BadgeGpu,
} from '../../../../shell/page/taskbarBadge';

const drawn = vi.hoisted(
  () => [] as { readonly icon: string; readonly ground: string }[],
);

vi.mock('../../../../shell/page/badgeImage', () => ({
  badgeImageOf: (icon: SVGSVGElement, ground: string) => {
    drawn.push({ icon: icon.outerHTML, ground });
    return icon.classList.contains('tool-canvas')
      ? Promise.reject(new Error('not drawn'))
      : Promise.resolve(`data:image/png;base64,${drawn.length}`);
  },
}));

const tab = (id: string, tool: ToolId): TabInfo => ({ id, tool, name: id });

const ground = 'rgb(1, 2, 3)';

const readyGpu: BadgeGpu = {
  device: () => ({}),
  refused: () => false,
  watch: () => () => undefined,
};

async function inWindow(
  run: (window: {
    readonly tabs: (tabs: readonly TabInfo[]) => Promise<void>;
    readonly turnDark: () => Promise<void>;
    readonly flushPaint: () => Promise<void>;
    readonly posted: readonly ToHost[];
  }) => Promise<void>,
  platform?: string,
  gpu: BadgeGpu = readyGpu,
): Promise<void> {
  drawn.length = 0;
  const dom = new JSDOM('<!doctype html><main></main>', {
    pretendToBeVisual: true,
  });
  if (platform !== undefined) {
    dom.window.document.documentElement.dataset.platform = platform;
  }
  const queryOf = (media: string) =>
    Object.assign(new dom.window.EventTarget(), {
      matches: false,
      media,
      onchange: null,
      addListener: () => undefined,
      removeListener: () => undefined,
    });
  const queries = new Map<string, ReturnType<typeof queryOf>>();
  dom.window.matchMedia = (media: string) => {
    const query = queries.get(media) ?? queryOf(media);
    queries.set(media, query);
    return query;
  };
  Object.defineProperty(dom.window, 'devicePixelRatio', { value: 1.25 });
  const frames = new Map<number, FrameRequestCallback>();
  let nextFrame = 1;
  const globals = {
    window: dom.window,
    document: dom.window.document,
    Element: dom.window.Element,
    HTMLElement: dom.window.HTMLElement,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    requestAnimationFrame: (callback: FrameRequestCallback) => {
      const id = nextFrame++;
      frames.set(id, callback);
      return id;
    },
    cancelAnimationFrame: (id: number) => {
      frames.delete(id);
    },
    IS_REACT_ACT_ENVIRONMENT: true,
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  const flushPaint = () =>
    act(async () => {
      const pending = [...frames.values()];
      frames.clear();
      for (const runFrame of pending) {
        runFrame(0);
      }
      await new Promise((resolve) => setTimeout(resolve, 0));
    });
  try {
    const { createRoot } = await import('react-dom/client');
    const main = dom.window.document.querySelector('main');
    assert.ok(main);
    const root = createRoot(main);
    const posted: ToHost[] = [];
    const store = createShellStore((message) => posted.push(message));
    await act(async () => {
      root.render(
        <ShellStore value={store}>
          <nav style={{ backgroundColor: ground }}>
            <TaskbarBadge {...(gpu !== undefined && { gpu })} />
          </nav>
        </ShellStore>,
      );
    });
    await run({
      tabs: (tabs) =>
        act(async () => {
          store.getState().receive({ type: 'tabs', tabs, active: tabs[0]?.id });
        }),
      turnDark: () =>
        act(async () => {
          queries
            .get('(prefers-color-scheme: dark)')
            ?.dispatchEvent(new dom.window.Event('change'));
        }),
      flushPaint,
      posted,
    });
    await act(async () => {
      root.unmount();
    });
  } finally {
    Object.assign(globalThis, saved);
  }
}

suite('Taskbar badge', () => {
  test('badges the window with the icon of the tool its tabs are all of after paint, on the ground of the tab row, drawn as at 100% at any scale, and clears it once a tab of another tool comes', () =>
    inWindow(async ({ tabs, flushPaint, posted }) => {
      await tabs([tab('1', 'commander'), tab('2', 'commander')]);
      assert.strictEqual(drawn.length, 0);
      assert.deepStrictEqual(posted, []);
      await flushPaint();
      assert.deepStrictEqual(posted, [
        {
          type: 'taskbarBadge',
          tool: 'commander',
          png: 'data:image/png;base64,1',
        },
      ]);
      assert.strictEqual(drawn.length, 1);
      assert.match(drawn[0]?.icon ?? '', /tool-commander/);
      assert.match(drawn[0]?.icon ?? '', /viewBox="0 0 16 16"/);
      assert.strictEqual(drawn[0]?.ground, 'rgb(1 2 3)');
      await tabs([tab('1', 'commander'), tab('3', 'terminal')]);
      assert.deepStrictEqual(posted.at(-1), { type: 'taskbarBadge' });
      assert.strictEqual(drawn.length, 1);
    }, 'win32'));

  test('draws the badge again once the system turns dark or light, as the icon and its ground take the colors of the theme', () =>
    inWindow(async ({ tabs, turnDark, flushPaint, posted }) => {
      await tabs([tab('1', 'git')]);
      await flushPaint();
      await turnDark();
      await flushPaint();
      assert.deepStrictEqual(
        posted.map((message) =>
          message.type === 'taskbarBadge' ? message.png : undefined,
        ),
        ['data:image/png;base64,1', 'data:image/png;base64,2'],
      );
    }, 'win32'));

  test('clears the badge when its image could not be drawn, rather than leaving the one of the tool before', () =>
    inWindow(async ({ tabs, flushPaint, posted }) => {
      await tabs([tab('1', 'git')]);
      await flushPaint();
      await tabs([tab('2', 'canvas')]);
      await flushPaint();
      assert.deepStrictEqual(posted.at(-1), { type: 'taskbarBadge' });
    }, 'win32'));

  test('tells nothing while the tabs of the window are not known, as a window still loading has none yet', () =>
    inWindow(async ({ posted }) => {
      assert.deepStrictEqual(posted, []);
    }, 'win32'));

  test('draws nothing on platforms without Windows taskbar overlay icons', () =>
    inWindow(async ({ tabs, flushPaint, posted }) => {
      await tabs([tab('1', 'commander')]);
      await flushPaint();
      assert.strictEqual(drawn.length, 0);
      assert.deepStrictEqual(posted, []);
    }, 'darwin'));

  test('waits until WebGPU startup settles before drawing the taskbar badge', async () => {
    let ready = false;
    const listeners = new Set<() => void>();
    const gpu: BadgeGpu = {
      device: () => (ready ? {} : undefined),
      refused: () => false,
      watch: (listener) => {
        listeners.add(listener);
        return () => listeners.delete(listener);
      },
    };
    await inWindow(
      async ({ tabs, flushPaint, posted }) => {
        await tabs([tab('1', 'commander')]);
        await flushPaint();
        assert.strictEqual(drawn.length, 0);
        assert.deepStrictEqual(posted, []);

        ready = true;
        await act(async () => {
          for (const listener of listeners) {
            listener();
          }
        });
        assert.strictEqual(drawn.length, 0);
        await flushPaint();
        assert.strictEqual(drawn.length, 1);
        assert.deepStrictEqual(posted, [
          {
            type: 'taskbarBadge',
            tool: 'commander',
            png: 'data:image/png;base64,1',
          },
        ]);
      },
      'win32',
      gpu,
    );
  });

  test('still redraws the taskbar badge on OS theme changes during later WebGPU device-loss recovery', async () => {
    let device: object | undefined = {};
    const gpu: BadgeGpu = {
      device: () => device,
      refused: () => false,
      watch: () => () => undefined,
    };
    await inWindow(
      async ({ tabs, turnDark, flushPaint, posted }) => {
        await tabs([tab('1', 'git')]);
        await flushPaint();
        assert.strictEqual(drawn.length, 1);

        device = undefined;
        await turnDark();
        await flushPaint();
        assert.strictEqual(drawn.length, 2);
        assert.deepStrictEqual(
          posted.map((message) =>
            message.type === 'taskbarBadge' ? message.png : undefined,
          ),
          ['data:image/png;base64,1', 'data:image/png;base64,2'],
        );
      },
      'win32',
      gpu,
    );
  });
});
