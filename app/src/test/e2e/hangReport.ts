import { spawn } from 'node:child_process';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import type { ElectronApplication, Page } from 'playwright-core';
import { onceFirstLoaded } from './firstLoad';

const liveApps = new Set<ElectronApplication>();

const askedWithin = 5000;
const pausedWithin = 4000;
const stacksWithin = 45_000;
const stackDepth = 40;
const cpuSampled = 1000;
const stepsKept = 20;

const steps: string[] = [];

export function hangStep(what: string): void {
  steps.push(`${new Date().toISOString()} ${what}`);
  steps.splice(0, steps.length - stepsKept);
}

export function stepsTaken(): string[] {
  return steps.splice(0);
}

export function bounded<T>(
  promise: Promise<T>,
  timeout: number,
): Promise<T | 'no answer'> {
  let timer: ReturnType<typeof setTimeout> | undefined;
  return Promise.race([
    promise,
    new Promise<'no answer'>((resolve) => {
      timer = setTimeout(() => resolve('no answer'), timeout);
    }),
  ]).finally(() => clearTimeout(timer));
}

export function hangWatched(app: ElectronApplication): void {
  liveApps.add(app);
  onceFirstLoaded(app, () =>
    app.evaluate(({ app: started, webContents }) => {
      const events: string[] = [];
      Reflect.set(globalThis, 'hangEvents', events);
      const noted = (what: string) => {
        events.push(`${new Date().toISOString()} ${what}`);
        events.splice(0, events.length - 100);
      };
      const watched = (contents: Electron.WebContents) => {
        const id = contents.id;
        contents.on('unresponsive', () => noted(`page ${id} unresponsive`));
        contents.on('responsive', () => noted(`page ${id} responsive again`));
        contents.on('render-process-gone', (_event, gone) =>
          noted(
            `page ${id} lost its renderer: ${gone.reason} ${gone.exitCode}`,
          ),
        );
      };
      for (const contents of webContents.getAllWebContents()) {
        watched(contents);
      }
      started.on('web-contents-created', (_event, contents) =>
        watched(contents),
      );
      started.on('child-process-gone', (_event, gone) =>
        noted(
          `${gone.type} process gone: ${gone.reason} ${gone.exitCode} ${gone.name ?? ''}`,
        ),
      );
      started.on('gpu-info-update', () => noted('GPU info updated'));
    }),
  );
}

export function hangForgotten(app: ElectronApplication): void {
  liveApps.delete(app);
}

interface CallFrame {
  readonly functionName: string;
  readonly url: string;
  readonly location: {
    readonly lineNumber: number;
    readonly columnNumber?: number;
  };
}

export function framesOf(frames: readonly CallFrame[]): string[] {
  return frames.map(
    ({ functionName, url, location }) =>
      `  at ${functionName === '' ? '(anonymous)' : functionName} ${url.split('/').at(-1) ?? url}:${location.lineNumber + 1}:${(location.columnNumber ?? 0) + 1}`,
  );
}

export function debuggerOf(
  environment: Readonly<Record<string, string | undefined>>,
  exists: (file: string) => boolean,
): string | undefined {
  return [environment['ProgramFiles(x86)'], environment.ProgramFiles]
    .flatMap((folder) =>
      folder === undefined
        ? []
        : [
            path.win32.join(
              folder,
              'Windows Kits',
              '10',
              'Debuggers',
              'x64',
              'cdb.exe',
            ),
          ],
    )
    .find(exists);
}

async function mainState(app: ElectronApplication): Promise<string[]> {
  const state = await bounded(
    app.evaluate(
      async ({ app: started, BrowserWindow }, { cores, sampled }) => {
        const windows = BrowserWindow.getAllWindows().map((window) => {
          const contents = window.webContents;
          return `window ${window.id}: visible ${String(window.isVisible())}, minimized ${String(window.isMinimized())}, focused ${String(window.isFocused())}; its page ${contents.id} in process ${contents.getOSProcessId()}: crashed ${String(contents.isCrashed())}, loading ${String(contents.isLoading())}, waiting for a response ${String(contents.isWaitingForResponse())}`;
        });
        started.getAppMetrics();
        await new Promise((resolve) => setTimeout(resolve, sampled));
        const processes = started
          .getAppMetrics()
          .map(
            ({ pid, type, serviceName, cpu, memory }) =>
              `${pid} ${type}${serviceName === undefined ? '' : ` ${serviceName}`}: ${cpu.percentCPUUsage.toFixed(1)}% CPU, ${cpu.idleWakeupsPerSecond} wakeups a second, ${Math.round(memory.workingSetSize / 1024)} MB`,
          );
        const gpu = await Promise.race([
          started.getGPUInfo('basic'),
          new Promise((resolve) =>
            setTimeout(() => resolve('no answer'), 3000),
          ),
        ]);
        const events: unknown = Reflect.get(globalThis, 'hangEvents');
        return [
          'Its windows:',
          ...windows,
          `Its processes over a second, the CPU a share of all ${cores} cores:`,
          ...processes,
          `GPU features: ${JSON.stringify(started.getGPUFeatureStatus())}`,
          `GPU info: ${JSON.stringify(gpu).slice(0, 2000)}`,
          'What happened to its pages and processes:',
          ...(Array.isArray(events) ? events.map(String) : ['nothing watched']),
        ];
      },
      { cores: os.availableParallelism(), sampled: cpuSampled },
    ),
    askedWithin + 5000,
  ).catch((error: unknown) => [`asking it failed: ${String(error)}`]);
  return state === 'no answer'
    ? ['The main process did not answer within 10 seconds']
    : ['The main process:', ...state];
}

async function pausedStack(
  app: ElectronApplication,
  page: Page,
): Promise<string[]> {
  const session = await bounded(
    app.context().newCDPSession(page),
    askedWithin,
  ).catch((error: unknown) => `failed: ${String(error)}`);
  if (typeof session === 'string') {
    return [`No session of DevTools with ${page.url()}: ${session}`];
  }
  try {
    const paused = new Promise<{
      readonly reason: string;
      readonly callFrames: readonly CallFrame[];
    }>((resolve) => {
      session.once('Debugger.paused', resolve);
    });
    void session.send('Debugger.enable').catch(() => undefined);
    void session.send('Debugger.pause').catch(() => undefined);
    const stack = await bounded(paused, pausedWithin);
    const resumed = Promise.all([
      session.send('Debugger.resume').catch(() => undefined),
      session.send('Debugger.disable').catch(() => undefined),
    ]);
    await bounded(resumed, askedWithin);
    const answered = await bounded(
      session.send('Runtime.evaluate', { expression: '1' }),
      askedWithin,
    ).catch((error: unknown) => `failed: ${String(error)}`);
    return [
      `The page ${page.url()}:`,
      stack === 'no answer'
        ? `  never paused within ${pausedWithin / 1000} seconds, its main thread idle, blocked, or busy in a script that ran since before the debugger was enabled`
        : `  paused for ${stack.reason} at:`,
      ...(stack === 'no answer' ? [] : framesOf(stack.callFrames.slice(0, 30))),
      answered === 'no answer'
        ? `  did not evaluate 1 within ${askedWithin / 1000} seconds after`
        : '  evaluated 1 after',
    ];
  } finally {
    void session.detach().catch(() => undefined);
  }
}

async function processesToSample(app: ElectronApplication): Promise<string[]> {
  const listed = await bounded(
    app.evaluate(({ app: started }) =>
      started
        .getAppMetrics()
        .filter(({ type }) => ['Browser', 'Tab', 'GPU'].includes(type))
        .map(({ pid, type }) => `${pid} ${type}`),
    ),
    askedWithin,
  ).catch(() => 'no answer' as const);
  return listed === 'no answer'
    ? [
        `${app.process().pid ?? ''} launcher of the app, as its main process did not answer`,
      ]
    : listed;
}

const debuggerTail = 20;

export function debuggerLinesOf(output: string): string[] {
  const lines = output.split(/\r?\n/).filter((line) => line.trim() !== '');
  const started = lines.findIndex((line) =>
    line.includes('Reading initial command'),
  );
  return started === -1
    ? lines.slice(-debuggerTail)
    : lines.slice(started + 1).filter((line) => !line.includes('.natvis'));
}

function stacksOf(debuggerPath: string, sampled: string): Promise<string[]> {
  const [pid = ''] = sampled.split(' ');
  const symbols = path.join(os.tmpdir(), 'hang-symbols');
  return new Promise((resolve) => {
    const output: Buffer[] = [];
    const child = spawn(
      debuggerPath,
      [
        '-pv',
        '-p',
        pid,
        '-y',
        `srv*${symbols}*https://msdl.microsoft.com/download/symbols`,
        '-c',
        `lm m electron; ~*k ${stackDepth}; q`,
      ],
      { windowsHide: true },
    );
    const timer = setTimeout(() => child.kill(), stacksWithin);
    child.stdout.on('data', (data: Buffer) => output.push(data));
    child.stderr.on('data', (data: Buffer) => output.push(data));
    child.on('error', (error) => output.push(Buffer.from(String(error))));
    child.on('close', () => {
      clearTimeout(timer);
      resolve([
        `The native stacks of ${sampled}:`,
        ...debuggerLinesOf(Buffer.concat(output).toString('utf8')),
      ]);
    });
  });
}

async function nativeStacks(app: ElectronApplication): Promise<string[]> {
  if (process.platform !== 'win32') {
    return [];
  }
  const debuggerPath = debuggerOf(process.env, fs.existsSync);
  if (debuggerPath === undefined) {
    return [
      'No native stacks, as no cdb.exe of the Debugging Tools for Windows is here',
    ];
  }
  const sampled = await processesToSample(app);
  const stacks = await Promise.all(
    sampled.map((each) => stacksOf(debuggerPath, each)),
  );
  return stacks.flat();
}

async function pageReport(app: ElectronApplication): Promise<string[]> {
  const [main, pages] = await Promise.all([
    mainState(app),
    Promise.all(app.windows().map((page) => pausedStack(app, page))),
  ]);
  return [...main, ...pages.flat()];
}

const reportsOf = (
  report: (app: ElectronApplication) => Promise<string[]>,
): Promise<string[][]> =>
  Promise.all(
    [...liveApps].map((app) =>
      report(app).catch((error: unknown) => [`No report: ${String(error)}`]),
    ),
  );

export const livePageReports = (): Promise<string[][]> => reportsOf(pageReport);

export const liveNativeStacks = (): Promise<string[][]> =>
  reportsOf(nativeStacks);
