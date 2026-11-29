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
        path.join('win-unpacked', 'Fastforward.exe'),
        path.join(
          'mac-arm64',
          'Fastforward.app',
          'Contents',
          'MacOS',
          'Fastforward',
        ),
        path.join('linux-unpacked', 'fastforward'),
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
});
