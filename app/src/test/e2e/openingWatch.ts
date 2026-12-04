import * as fs from 'node:fs';
import * as path from 'node:path';
import type { ContextBridge } from 'electron';
import type { Page } from 'playwright-core';

export interface Seen {
  readonly playing: boolean;
  readonly opening: boolean;
  readonly iconHidden: boolean | undefined;
  readonly addHidden: boolean | undefined;
  readonly hash: string;
}

interface Watched {
  readonly played: () => (Seen | undefined)[];
  readonly seenNow: () => Seen;
}

const watchedName = 'openingsWatched';

function recordOpenings(
  bridge: Pick<ContextBridge, 'exposeInMainWorld'>,
  name: string,
): void {
  const recorded = {
    played: new Array<Seen | undefined>(),
    seenNow(): Seen {
      const icon = document.querySelector('.tabs .title-bar-icon');
      const add = document.querySelector('.tabs .tab-add');
      const addStyle = add === null ? undefined : getComputedStyle(add);
      return {
        playing: document.documentElement.hasAttribute('data-opening'),
        opening: document.getElementById('opening') !== null,
        iconHidden:
          icon === null
            ? undefined
            : getComputedStyle(icon).visibility === 'hidden',
        addHidden:
          addStyle === undefined
            ? undefined
            : addStyle.pointerEvents === 'none',
        hash: location.hash,
      };
    },
  };
  const { played } = recorded;
  let shown: Element | null = null;
  new MutationObserver(() => {
    const canvas = document.querySelector('#opening > canvas.opening-icon');
    if (canvas !== null && canvas !== shown) {
      played.push(undefined);
    }
    shown = canvas;
    if (
      played.length > 0 &&
      played.at(-1) === undefined &&
      document.querySelector('.tabs .title-bar-icon') !== null
    ) {
      played[played.length - 1] = recorded.seenNow();
    }
  }).observe(document, { childList: true, subtree: true });
  const watched: Watched = {
    played: () => [...played],
    seenNow: () => recorded.seenNow(),
  };
  bridge.exposeInMainWorld(name, watched);
}

function preloadOnReady(
  electron: Pick<typeof import('electron'), 'app' | 'session'>,
  argv: string[],
  resolve: (file: string) => string,
  hook: string,
  preload: string,
): void {
  const at = argv.findIndex(
    (arg, index) => argv[index - 1] === '-r' && resolve(arg) === hook,
  );
  argv.splice(at - 1, 2);
  electron.app.once('ready', () => {
    electron.session.defaultSession.registerPreloadScript({
      type: 'frame',
      filePath: preload,
    });
  });
}

export function openingsWatchedFrom(folder: string): string[] {
  const hook = path.join(folder, 'openingHook.cjs');
  const preload = path.join(folder, 'openingPreload.cjs');
  fs.writeFileSync(
    preload,
    `(${recordOpenings.toString()})(require('electron').contextBridge, ${JSON.stringify(watchedName)});\n`,
  );
  fs.writeFileSync(
    hook,
    `(${preloadOnReady.toString()})(require('electron'), process.argv, require('node:path').resolve, __filename, ${JSON.stringify(preload)});\n`,
  );
  return ['-r', hook];
}

export function openingsPlayed(page: Page): Promise<(Seen | undefined)[]> {
  return page.evaluate((name): (Seen | undefined)[] => {
    const watched: Watched = Reflect.get(globalThis, name);
    return watched.played();
  }, watchedName);
}

export function seen(page: Page): Promise<Seen> {
  return page.evaluate((name): Seen => {
    const watched: Watched = Reflect.get(globalThis, name);
    return watched.seenNow();
  }, watchedName);
}
