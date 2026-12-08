import { brand } from '../../lib/shared/brand';
import { noOpeningSwitch } from '../../shell/shared/opening';
import { spawnSync, type ChildProcess } from 'node:child_process';
import * as os from 'node:os';
import * as path from 'node:path';
import { _electron, type ElectronApplication } from 'playwright-core';
import { strings } from '../../lib/shared/strings';
import { appQuitIn, lastLogged, rememberProfile } from './appLogs';
import { fsyncTook, groupListed, kernelStacksOf } from './hangSample';
import { hangForgotten, hangWatched } from './hangReport';
import { onceFirstLoaded } from './firstLoad';

export const appFolder = path.join(__dirname, '..', '..', '..');

export function within<T>(
  promise: Promise<T>,
  what: string,
  timeout = 10_000,
): Promise<T> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<never>((_, reject) => {
      timer = setTimeout(
        () => reject(new Error(`Timed out waiting for ${what}`)),
        timeout,
      );
    }),
  ]).finally(() => clearTimeout(timer));
}

async function answeredToQuit(app: ElectronApplication): Promise<boolean> {
  for (const page of app.windows()) {
    const asked = page.locator('.confirm-popup', {
      has: page.locator('.shortcuts-title', {
        hasText: strings.confirm.quitTitle,
      }),
    });
    if ((await asked.count()) === 0) {
      continue;
    }
    const withoutSaving = asked.locator('.confirm-button', {
      hasText: strings.confirm.dontSave,
    });
    const answer =
      (await withoutSaving.count()) > 0
        ? withoutSaving
        : asked.locator('.confirm-button.default');
    if (
      await answer.click({ timeout: 500 }).then(
        () => true,
        () => false,
      )
    ) {
      return true;
    }
  }
  return false;
}

async function answeringToQuit(
  app: ElectronApplication,
  ended: AbortSignal,
): Promise<void> {
  while (!ended.aborted) {
    await answeredToQuit(app).catch(() => false);
    await new Promise((resolve) => setTimeout(resolve, 50));
  }
}

const appQuitsWithin = 10_000;
const processEndsWithin = 30_000;

const closedByTests = new WeakSet<ElectronApplication>();
const profileOf = new WeakMap<ElectronApplication, string>();
const launchedOf = new WeakMap<
  ElectronApplication,
  { readonly child: ChildProcess; exitedAt?: number }
>();

export function expectExit(app: ElectronApplication): Promise<void> {
  closedByTests.add(app);
  hangForgotten(app);
  const child = app.process();
  if (child.exitCode !== null || child.signalCode !== null) {
    return Promise.resolve();
  }
  return within(
    new Promise<void>((resolve) => {
      child.once('exit', () => resolve());
    }),
    'the app to exit',
    appQuitsWithin,
  );
}

export async function closeOrKill(app: ElectronApplication): Promise<void> {
  closedByTests.add(app);
  hangForgotten(app);
  const closing = app.close();
  const ended = new AbortController();
  const answering = answeringToQuit(app, ended.signal);
  let logged: string[] | undefined;
  let sampled: string[] = [];
  let group: string[] = [];
  let flushed = 0;
  const closeStarted = Date.now();
  let exitedAfter: number | undefined;
  let failure: string | undefined;
  const profile = profileOf.get(app) ?? '';
  try {
    await within(closing, 'the app to close', appQuitsWithin);
  } catch {
    if (!appQuitIn(lastLogged(profile, 40))) {
      failure = `The app did not quit within ${appQuitsWithin / 1000} seconds and was killed`;
    } else {
      try {
        await within(closing, 'the app to end', processEndsWithin);
      } catch {
        failure = `The app quit within ${appQuitsWithin / 1000} seconds, but its process did not end within ${processEndsWithin / 1000} seconds more and was killed`;
      }
    }
  }
  try {
    if (failure !== undefined) {
      const launched = launchedOf.get(app);
      exitedAfter =
        launched?.exitedAt === undefined
          ? undefined
          : launched.exitedAt - closeStarted;
      logged = lastLogged(profile, 40);
      group = groupListed(launched?.child.pid);
      flushed = fsyncTook(profile === '' ? os.tmpdir() : profile);
      sampled = kernelStacksOf(launched?.child.pid);
      if (launched !== undefined) {
        killWithChildren(launched.child);
      }
      closing.catch(() => undefined);
    }
  } finally {
    ended.abort();
  }
  await answering;
  if (failure !== undefined) {
    throw new Error(
      [
        `${failure}, the last lines it logged:\n${(logged ?? []).join('\n')}`,
        exitedAfter === undefined
          ? 'Its main process had not exited'
          : `Its main process exited ${exitedAfter} ms after the close began, but its output stayed open`,
        `The processes of its group, or of its tree on Windows:\n${group.join('\n')}`,
        `A write of 4 KB and its flush beside its profile took ${Math.round(flushed)} ms`,
        ...(sampled.length > 0
          ? [
              `Its threads, the kernel's frames too, dumped before it was killed:\n${sampled.join('\n')}`,
            ]
          : []),
      ].join('\n'),
    );
  }
}

function killWithChildren(child: ChildProcess): void {
  if (process.platform === 'win32' && child.pid !== undefined) {
    spawnSync('taskkill', ['/pid', String(child.pid), '/t', '/f']);
    return;
  }
  if (child.pid !== undefined) {
    try {
      process.kill(-child.pid, 'SIGKILL');
      return;
    } catch {
      child.kill('SIGKILL');
      return;
    }
  }
  child.kill('SIGKILL');
}

export const baseSettings = {
  scrolling: { smooth: true },
  text: { wordWrap: false, showWhitespace: true },
  tools: {
    diff: { diffLayout: 'inline' },
    git: { columnWidths: [300, 300] },
  },
};

export function savedTabs(
  roots: readonly string[],
  active: string,
): { tabs: unknown[]; activeTab: string } {
  return {
    tabs: roots.map((root, index) => ({
      id: String(index + 1),
      tool: 'git',
      root,
    })),
    activeTab: String(roots.indexOf(active) + 1),
  };
}

export function schemeAsked(): { colorScheme: 'light' | 'dark' } {
  return {
    colorScheme:
      process.env[`${brand.envPrefix}TEST_LIGHT`] === '1' ? 'light' : 'dark',
  };
}

function scaleAsked(scale: number | undefined): string[] {
  const asked =
    scale === undefined
      ? process.env[`${brand.envPrefix}TEST_SCALE`]
      : String(scale);
  return asked === undefined || asked === ''
    ? []
    : [`--force-device-scale-factor=${asked}`];
}

const gpuWithoutOne = [
  '--enable-unsafe-webgpu',
  '--ignore-gpu-blocklist',
  ...(process.platform === 'linux'
    ? ['--use-webgpu-adapter=swiftshader', '--enable-unsafe-swiftshader']
    : []),
  ...(process.platform === 'win32' ? ['--disable-gpu-rasterization'] : []),
];

export function appArguments(profile: string, ...after: string[]): string[] {
  return [appFolder, `--user-data-dir=${profile}`, ...after];
}

export async function launchApp(
  profile: string,
  {
    before = [],
    after = [],
    env,
    scale,
    colorScheme = schemeAsked().colorScheme,
    opening = false,
  }: {
    readonly scale?: number;
    readonly before?: readonly string[];
    readonly after?: readonly string[];
    readonly env?: Record<string, string>;
    readonly colorScheme?: 'light' | 'dark';
    readonly opening?: boolean;
  } = {},
): Promise<ElectronApplication> {
  rememberProfile(profile);
  const app = await _electron.launch({
    args: [
      ...gpuWithoutOne,
      ...scaleAsked(scale),
      ...(opening ? [] : [`--${noOpeningSwitch}`]),
      ...before,
      ...appArguments(profile, ...after),
    ],
    cwd: appFolder,
    colorScheme,
    ...(env === undefined ? {} : { env }),
  });
  profileOf.set(app, profile);
  hangWatched(app);
  const launched: { readonly child: ChildProcess; exitedAt?: number } = {
    child: app.process(),
  };
  launchedOf.set(app, launched);
  app.process().once('exit', (code, signal) => {
    launched.exitedAt = Date.now();
    if (!closedByTests.has(app)) {
      process.stderr.write(
        `The app ended before its test closed it, with exit code ${String(code)} and signal ${String(signal)}, the last lines it logged:\n${lastLogged(profile).join('\n')}\n`,
      );
    }
  });
  const display = Number(process.env[`${brand.envPrefix}TEST_DISPLAY`] ?? '');
  if (Number.isInteger(display) && display > 0) {
    onceFirstLoaded(app, () =>
      app.evaluate(({ app: started, BrowserWindow, screen }, number) => {
        const target = screen.getAllDisplays()[number - 1];
        if (target === undefined) {
          return;
        }
        const moved = (window: Electron.BrowserWindow) => {
          const bounds = window.getBounds();
          const from = screen.getDisplayMatching(bounds).workArea;
          if (from.x === target.workArea.x && from.y === target.workArea.y) {
            return;
          }
          window.setPosition(
            target.workArea.x + Math.max(0, bounds.x - from.x),
            target.workArea.y + Math.max(0, bounds.y - from.y),
          );
        };
        for (const window of BrowserWindow.getAllWindows()) {
          moved(window);
        }
        started.on('browser-window-created', (_event, window) => {
          moved(window);
        });
      }, display),
    );
  }
  if (process.platform !== 'linux') {
    onceFirstLoaded(app, () =>
      app.evaluate(({ app: started, BrowserWindow }) => {
        for (const window of BrowserWindow.getAllWindows()) {
          window.setIgnoreMouseEvents(true);
        }
        started.on('browser-window-created', (_event, window) => {
          window.setIgnoreMouseEvents(true);
        });
      }),
    );
  }
  return app;
}
