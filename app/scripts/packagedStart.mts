import { brand } from '../src/lib/shared/brand.ts';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import type { Browser } from 'playwright-core';

const debuggingPort = 9339;

interface Exit {
  readonly code: number | null;
  readonly signal: string | null;
}

function exitOf({ code, signal }: Exit): string {
  return signal === null ? `exited with ${code}` : `was killed by ${signal}`;
}

export function quitProblem(exit: Exit | 'hung'): string | undefined {
  if (exit === 'hung') {
    return 'The packaged app did not quit once its windows closed';
  }
  return exit.code === 0 && exit.signal === null
    ? undefined
    : `The packaged app ${exitOf(exit)} as it quit`;
}

export async function connectedOrGone<T>(
  connect: () => Promise<T>,
  exited: Promise<Exit>,
  deadline: number,
): Promise<T> {
  let gone: Exit | undefined;
  void exited.then((exit) => {
    gone = exit;
  });
  for (;;) {
    try {
      return await connect();
    } catch (error) {
      await Promise.resolve();
      if (gone !== undefined) {
        throw new Error(
          `The packaged app ${exitOf(gone)} before its debugging port answered`,
          { cause: error },
        );
      }
      if (Date.now() > deadline) {
        throw error;
      }
      await Promise.race([
        exited,
        new Promise((resolve) => setTimeout(resolve, 500)),
      ]);
    }
  }
}

const marker = 'packaged-marker.txt';

export function unpackedExecutable(
  platform: NodeJS.Platform,
  release: string,
): string {
  switch (platform) {
    case 'win32':
      return path.join(release, 'win-unpacked', `${brand.name}.exe`);
    case 'darwin':
      return path.join(
        release,
        'mac-arm64',
        `${brand.name}.app`,
        'Contents',
        'MacOS',
        brand.name,
      );
    default:
      return path.join(release, 'linux-unpacked', brand.slug);
  }
}

export function switchesOf(platform: NodeJS.Platform): string[] {
  return [
    '--enable-unsafe-webgpu',
    '--ignore-gpu-blocklist',
    ...(platform === 'linux'
      ? ['--use-webgpu-adapter=swiftshader', '--no-sandbox']
      : []),
    ...(platform === 'win32' ? ['--disable-gpu-rasterization'] : []),
  ];
}

async function started(): Promise<void> {
  const { chromium } = await import('playwright-core');
  const folder = fs.mkdtempSync(path.join(os.tmpdir(), 'packaged-'));
  const profile = path.join(folder, 'profile');
  const listed = path.join(folder, 'listed');
  fs.mkdirSync(profile);
  fs.mkdirSync(listed);
  fs.writeFileSync(path.join(listed, marker), 'packaged\n');
  fs.writeFileSync(
    path.join(profile, 'state.json'),
    JSON.stringify({
      tabs: [{ id: '1', tool: 'commander', root: listed }],
      activeTab: '1',
    }),
  );
  const executablePath = unpackedExecutable(
    process.platform,
    path.join(import.meta.dirname, '..', 'release'),
  );
  const child = spawn(
    executablePath,
    [
      ...switchesOf(process.platform),
      `--remote-debugging-port=${debuggingPort}`,
      `--user-data-dir=${profile}`,
    ],
    { stdio: 'inherit' },
  );
  const exited = new Promise<Exit>((resolve) => {
    child.once('exit', (code, signal) => resolve({ code, signal }));
    child.once('error', () => resolve({ code: 1, signal: null }));
  });
  let browser: Browser | undefined;
  const app = {
    firstWindow: async (connection: Browser) => {
      const opened = Date.now() + 60_000;
      for (;;) {
        const [page] = connection
          .contexts()
          .flatMap((context) => context.pages())
          .filter((each) => each.url().startsWith('app://'));
        if (page !== undefined) {
          return page;
        }
        if (Date.now() > opened) {
          throw new Error('The packaged app opened no window of its own page');
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    },
    close: async (connection: Browser | undefined) => {
      if (connection === undefined) {
        if (child.exitCode === null && child.signalCode === null) {
          child.kill();
        }
        const exit = await Promise.race([
          exited,
          new Promise<'hung'>((resolve) =>
            setTimeout(() => resolve('hung'), 10_000),
          ),
        ]);
        return quitProblem(exit);
      }
      for (const page of connection
        .contexts()
        .flatMap((context) => context.pages())) {
        await page.close().catch(() => undefined);
      }
      const exit = await Promise.race([
        exited,
        new Promise<'hung'>((resolve) =>
          setTimeout(() => resolve('hung'), 20_000),
        ),
      ]);
      if (exit === 'hung') {
        child.kill();
        await Promise.race([
          exited,
          new Promise((resolve) => setTimeout(resolve, 10_000)),
        ]);
      }
      return quitProblem(exit);
    },
  };
  let problem: string | undefined;
  try {
    browser = await connectedOrGone(
      () => chromium.connectOverCDP(`http://127.0.0.1:${debuggingPort}`),
      exited,
      Date.now() + 60_000,
    );
    const page = await app.firstWindow(browser);
    const deadline = Date.now() + 60_000;
    for (;;) {
      const names = await page.evaluate(() =>
        [...document.querySelectorAll('.commander-layer')].flatMap((layer) => {
          const seen = 'seenLines' in layer ? layer.seenLines : undefined;
          const lines: unknown =
            typeof seen === 'function' ? Reflect.apply(seen, layer, []) : [];
          return Array.isArray(lines)
            ? lines.map((line: unknown) => {
                const name =
                  typeof line === 'object' && line !== null && 'name' in line
                    ? line.name
                    : undefined;
                const extension =
                  typeof line === 'object' &&
                  line !== null &&
                  'extension' in line
                    ? line.extension
                    : undefined;
                return [name, extension]
                  .filter(
                    (part): part is string =>
                      typeof part === 'string' && part !== '',
                  )
                  .join('.');
              })
            : [];
        }),
      );
      if (names.includes(marker)) {
        break;
      }
      if (Date.now() > deadline) {
        throw new Error(
          `The packaged app listed no ${marker}, but ${JSON.stringify(names)}`,
        );
      }
      await new Promise((resolve) => setTimeout(resolve, 200));
    }
    console.log(
      `The packaged app at ${executablePath} started and listed a folder`,
    );
  } finally {
    try {
      problem = await app.close(browser);
    } catch (closeError) {
      problem ??=
        closeError instanceof Error ? closeError.message : String(closeError);
    }
    try {
      fs.rmSync(folder, {
        recursive: true,
        force: true,
        maxRetries: 10,
        retryDelay: 200,
      });
    } catch {}
  }
  if (problem !== undefined) {
    throw new Error(problem);
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await started();
}
