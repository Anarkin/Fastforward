import * as path from 'node:path';
import { app, BrowserWindow, nativeTheme, screen, shell } from 'electron';
import { appNameSwitch } from '../shell/shared/bridge';
import { shellKeymap } from '../shell/shared/keymap';
import { pressed, pressOfInput } from '../lib/shared/keymap';
import { brand } from '../lib/shared/brand';
import { strings } from '../lib/shared/strings';
import type { Settings } from '../shell/main/settings';
import { externalUrl, keepOnAppPage, lockDown } from './lockDown';
import {
  firstWindowSize,
  restoresMaximized,
  visibleBounds,
} from './windowPlacement';
import { keptBounds } from './savedBounds';
import { windowPixels } from './windowPixels';
import type { Place, SavedPlace } from './places';

const titleBarHeight = 44;

export function windowBackground(settings: Settings): string {
  return (
    nativeTheme.shouldUseDarkColors
      ? settings.colors.dark
      : settings.colors.light
  ).background;
}

export function createWindow(
  saved: SavedPlace,
  settings: Settings,
  shown: boolean,
  dist: string,
  development: boolean,
  onPlaceChanged?: () => void,
): {
  readonly window: BrowserWindow;
  readonly place: () => Place;
  readonly showFirst: () => void;
} {
  const workAreas = screen.getAllDisplays().map((display) => display.workArea);
  const size = firstWindowSize(screen.getPrimaryDisplay().workArea);
  const bounds = visibleBounds(saved.bounds, workAreas);
  const window = new BrowserWindow({
    ...(bounds ?? size),
    title: brand.name,
    show: false,
    backgroundColor: windowBackground(settings),
    ...(process.platform !== 'darwin' && {
      icon: path.join(
        dist,
        process.platform === 'win32' ? 'icon.ico' : 'icon.png',
      ),
    }),
    titleBarStyle: 'hidden',
    trafficLightPosition: { x: 12, y: (titleBarHeight - 12) / 2 },
    webPreferences: {
      preload: path.join(dist, 'preload.js'),
      additionalArguments: [
        appNameSwitch + strings.app.name(app.getVersion(), development),
      ],
      contextIsolation: true,
      sandbox: true,
      nodeIntegration: false,
      spellcheck: false,
    },
  });
  const { maximized } = saved;
  const asked = bounds ?? size;
  const sized = windowPixels()
    .sizeTo(window, {
      width: asked.width,
      height: asked.height,
    })
    .catch(() => undefined);
  let showing = shown;
  const showFirst = () => {
    if (showing) {
      showing = false;
      void sized.then(() => {
        if (window.isDestroyed()) {
          return;
        }
        if (maximized) {
          window.maximize();
        }
        window.show();
      });
    }
  };
  window.once('ready-to-show', showFirst);
  const reportsUserMoves = process.platform !== 'linux';
  const placeChanged = () => {
    if (window.isVisible() && !window.isMinimized()) {
      onPlaceChanged?.();
    }
  };
  const restores = restoresMaximized(window, maximized);
  window.on('maximize', () => {
    restores();
    placeChanged();
  });
  window.on('unmaximize', () => {
    restores();
    placeChanged();
  });
  const kept = keptBounds(
    window,
    bounds ?? { ...window.getNormalBounds(), ...size },
  );
  window.on('resize', () => {
    restores();
    if (reportsUserMoves) {
      if (
        window.isVisible() &&
        !window.isMinimized() &&
        !window.isMaximized() &&
        !window.isFullScreen() &&
        kept.resize()
      ) {
        placeChanged();
      }
    } else {
      placeChanged();
    }
  });
  window.on('resized', () => {
    kept.resized();
    placeChanged();
  });
  window.on('move', () => {
    kept.moved();
    placeChanged();
  });
  window.webContents.setWindowOpenHandler(({ url }) => {
    const external = externalUrl(url);
    if (external !== undefined) {
      void shell.openExternal(external);
    }
    return { action: 'deny' };
  });
  keepOnAppPage(window.webContents);
  lockDown(window.webContents.session);
  window.webContents.on('before-input-event', (event, input) => {
    if (
      !window.isDestroyed() &&
      input.type === 'keyDown' &&
      pressed(shellKeymap.devTools, pressOfInput(input), false)
    ) {
      window.webContents.toggleDevTools();
      event.preventDefault();
    }
  });
  return {
    window,
    place: () => ({
      bounds: reportsUserMoves ? kept.bounds() : window.getNormalBounds(),
      maximized: restores(),
    }),
    showFirst,
  };
}
