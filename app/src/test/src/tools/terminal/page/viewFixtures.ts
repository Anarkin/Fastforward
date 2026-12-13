import * as assert from 'node:assert';
import { JSDOM } from 'jsdom';
import { noop } from '../../../../helpers/fixtures';
import type { Xterm } from '../../../../../tools/terminal/page/view';

export function posingAsXterm(fake: object): Xterm {
  // oxlint-disable-next-line typescript/no-unsafe-type-assertion
  return fake as unknown as Xterm;
}

export const quiet = () => ({ dispose: noop });

export const scrolls: (() => void)[] = [];

export class QuietTerminal {
  readonly parser = {
    registerCsiHandler: quiet,
    registerEscHandler: quiet,
  };
  readonly active = {
    cursorX: 0,
    cursorY: 0,
    baseY: 0,
    viewportY: 0,
    getLine: noop,
  };
  readonly buffer = { active: this.active, onBufferChange: quiet };
  onWriteParsed = quiet;
  onRender = quiet;
  onCursorMove = quiet;
  onScroll = (scrolled: () => void) => {
    scrolls.push(scrolled);
    return quiet();
  };
  onSelectionChange = quiet;
  onBinary: (listener: (data: string) => void) => object = quiet;
  refresh = quiet;
}

export class QuietAddon {
  onContextLoss() {}
  dispose() {}
}

export function withPage(
  run: (screen: HTMLElement, painted: () => void) => void,
): void {
  const dom = new JSDOM('<!doctype html><main><div></div></main>');
  dom.window.matchMedia = () =>
    Object.assign(new dom.window.EventTarget(), {
      matches: false,
      media: '',
      onchange: null,
      addListener: noop,
      removeListener: noop,
    });
  const frames: (() => void)[] = [];
  const globals = {
    requestAnimationFrame: (frame: () => void) => frames.push(frame),
    cancelAnimationFrame: noop,
    window: dom.window,
    document: dom.window.document,
    getComputedStyle: dom.window.getComputedStyle.bind(dom.window),
    matchMedia: dom.window.matchMedia,
    addEventListener: dom.window.addEventListener.bind(dom.window),
    removeEventListener: dom.window.removeEventListener.bind(dom.window),
    devicePixelRatio: 1,
    OffscreenCanvas: class {
      getContext() {
        return null;
      }
    },
    ResizeObserver: class {
      observe() {}
      disconnect() {}
    },
  };
  const saved = Object.fromEntries(
    Object.keys(globals).map((name) => [name, Reflect.get(globalThis, name)]),
  );
  Object.assign(globalThis, globals);
  try {
    const screen = dom.window.document.querySelector('div');
    assert.ok(screen);
    run(screen, () => {
      for (const frame of frames.splice(0)) {
        frame();
      }
    });
  } finally {
    Object.assign(globalThis, saved);
  }
}
