import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { spawn } from 'node:child_process';
import { pathToFileURL } from 'node:url';
import type { Browser, BrowserType } from 'playwright-core';

const debuggingPort = 9339;

async function connected(
  chromium: BrowserType,
  deadline: number,
): Promise<Browser> {
  for (;;) {
    try {
      return await chromium.connectOverCDP(`http://127.0.0.1:${debuggingPort}`);
    } catch (error) {
      if (Date.now() > deadline) {
        throw error;
      }
      await new Promise((resolve) => setTimeout(resolve, 500));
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
      return path.join(release, 'win-unpacked', 'Fastforward.exe');
    case 'darwin':
      return path.join(
        release,
        'mac-arm64',
        'Fastforward.app',
        'Contents',
        'MacOS',
        'Fastforward',
      );
    default:
      return path.join(release, 'linux-unpacked', 'fastforward');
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
  const exited = new Promise<number | null>((resolve) =>
    child.once('exit', (code) => resolve(code)),
  );
  const browser = await connected(chromium, Date.now() + 60_000);
  const app = {
    firstWindow: async () => {
      const opened = Date.now() + 60_000;
      for (;;) {
        const [page] = browser
          .contexts()
          .flatMap((context) => context.pages())
          .filter((each) => each.url().startsWith('fastforward://'));
        if (page !== undefined) {
          return page;
        }
        if (Date.now() > opened) {
          throw new Error('The packaged app opened no window of its own page');
        }
        await new Promise((resolve) => setTimeout(resolve, 200));
      }
    },
    close: async () => {
      for (const page of browser
        .contexts()
        .flatMap((context) => context.pages())) {
        await page.close().catch(() => undefined);
      }
      const code = await Promise.race([
        exited,
        new Promise<'hung'>((resolve) =>
          setTimeout(() => resolve('hung'), 20_000),
        ),
      ]);
      if (code === 'hung') {
        child.kill();
        throw new Error(
          'The packaged app did not quit once its windows closed',
        );
      }
    },
  };
  try {
    const page = await app.firstWindow();
    const deadline = Date.now() + 60_000;
    for (;;) {
      const names = await page.evaluate(() =>
        [...document.querySelectorAll('.commander-layer')].flatMap((layer) => {
          const seen: unknown = Reflect.get(layer, 'seenLines');
          const lines: unknown =
            typeof seen === 'function' ? Reflect.apply(seen, layer, []) : [];
          return Array.isArray(lines)
            ? lines.map((line: unknown) =>
                ['name', 'extension']
                  .map((key) =>
                    typeof line === 'object' && line !== null
                      ? Reflect.get(line, key)
                      : undefined,
                  )
                  .filter((part) => typeof part === 'string' && part !== '')
                  .join('.'),
              )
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
    await app.close();
    fs.rmSync(folder, {
      recursive: true,
      force: true,
      maxRetries: 10,
      retryDelay: 200,
    });
  }
}

if (import.meta.url === pathToFileURL(process.argv[1] ?? '').href) {
  await started();
}
