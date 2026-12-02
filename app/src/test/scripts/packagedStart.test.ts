import { brand } from '../../lib/shared/brand';
import * as assert from 'node:assert';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { beforeAll, suite, test } from 'vitest';

interface PackagedStart {
  readonly unpackedExecutable: (
    platform: NodeJS.Platform,
    release: string,
  ) => string;
  readonly switchesOf: (platform: NodeJS.Platform) => string[];
  readonly quitProblem: (
    exit:
      { readonly code: number | null; readonly signal: string | null } | 'hung',
  ) => string | undefined;
  readonly connectedOrGone: <T>(
    connect: () => Promise<T>,
    exited: Promise<{
      readonly code: number | null;
      readonly signal: string | null;
    }>,
    deadline: number,
  ) => Promise<T>;
}

async function loadPackagedStart(): Promise<PackagedStart> {
  const loaded: PackagedStart = await import(
    pathToFileURL(
      path.join(__dirname, '..', '..', '..', 'scripts', 'packagedStart.mts'),
    ).href
  );
  return loaded;
}

suite('Starting the packaged app', () => {
  let script: PackagedStart;

  beforeAll(async () => {
    script = await loadPackagedStart();
  });

  test('starts the executable electron-builder leaves unpacked for each system, under the name it gives it there', () => {
    const release = path.join('app', 'release');
    assert.deepStrictEqual(
      (['win32', 'darwin', 'linux'] as const).map((platform) =>
        path.relative(release, script.unpackedExecutable(platform, release)),
      ),
      [
        path.join('win-unpacked', `${brand.name}.exe`),
        path.join(
          'mac-arm64',
          `${brand.name}.app`,
          'Contents',
          'MacOS',
          brand.name,
        ),
        path.join('linux-unpacked', brand.slug),
      ],
    );
  });

  test('gives it WebGPU drawn in software, as the machines of CI have no GPU, and no sandbox on Linux, whose helper a folder unpacked owns no root for', () => {
    assert.ok(script.switchesOf('linux').includes('--no-sandbox'));
    assert.ok(!script.switchesOf('win32').includes('--no-sandbox'));
    assert.ok(
      (['win32', 'darwin', 'linux'] as const).every((platform) =>
        script.switchesOf(platform).includes('--enable-unsafe-webgpu'),
      ),
    );
  });

  test('takes the app for quit well only once it exits with 0, not killed by a signal or ending with an error', () => {
    assert.strictEqual(
      script.quitProblem({ code: 0, signal: null }),
      undefined,
    );
    assert.match(
      script.quitProblem({ code: 3, signal: null }) ?? '',
      /exited with 3/,
    );
    assert.match(
      script.quitProblem({ code: null, signal: 'SIGSEGV' }) ?? '',
      /SIGSEGV/,
    );
    assert.match(script.quitProblem('hung') ?? '', /did not quit/);
  });

  test('fails at once when the app exits before its debugging port answers, rather than trying it until the deadline', async () => {
    const exit = { code: 1, signal: null };
    await assert.rejects(
      script.connectedOrGone(
        () => Promise.reject(new Error('refused')),
        Promise.resolve(exit),
        Number.MAX_SAFE_INTEGER,
      ),
      /exited with 1 before/,
    );
  });

  test('gives up on a debugging port that never answers once the deadline has passed', async () => {
    await assert.rejects(
      script.connectedOrGone(
        () => Promise.reject(new Error('refused')),
        new Promise(() => undefined),
        0,
      ),
      /refused/,
    );
  });

  test('connects once the debugging port answers', async () => {
    assert.strictEqual(
      await script.connectedOrGone(
        () => Promise.resolve('browser'),
        new Promise(() => undefined),
        Number.MAX_SAFE_INTEGER,
      ),
      'browser',
    );
  });
});
