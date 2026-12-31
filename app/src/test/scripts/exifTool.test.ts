import * as assert from 'node:assert';
import { createHash } from 'node:crypto';
import * as fs from 'node:fs';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import {
  ensureExifTool,
  tarCommandOf,
  type ExifToolPackage,
} from '../../../scripts/exifTool.mts';

const asset = new TextEncoder().encode('the package of ExifTool');

const packages: Partial<Record<string, ExifToolPackage>> = {
  'linux-x64': {
    url: 'https://example.com/exiftool-linux.tgz',
    sha256: createHash('sha256').update(asset).digest('hex'),
    program: 'exiftool',
    entries: [
      { from: path.join('package', 'bin', 'exiftool'), to: 'exiftool' },
      { from: path.join('package', 'bin', 'lib'), to: 'lib' },
      { from: path.join('package', 'LICENSE'), to: 'LICENSE' },
    ],
  },
};

const noWait = () => Promise.resolve();

const refused = () => Promise.reject(new Error('no download'));

function unpackInto(file: string, into: string): void {
  assert.deepStrictEqual(fs.readFileSync(file), Buffer.from(asset));
  fs.mkdirSync(path.join(into, 'package', 'bin', 'lib'), { recursive: true });
  fs.writeFileSync(path.join(into, 'package', 'bin', 'exiftool'), 'exiftool');
  fs.writeFileSync(
    path.join(into, 'package', 'bin', 'lib', 'ExifTool.pm'),
    'module',
  );
  fs.writeFileSync(path.join(into, 'package', 'LICENSE'), 'license');
  fs.writeFileSync(path.join(into, 'package', 'README'), 'ignored');
}

suite('ensureExifTool', () => {
  let root: string;
  let folder: string;
  let archives: string;

  beforeEach(() => {
    root = fs.mkdtempSync(path.join(os.tmpdir(), 'exiftool-fetch-'));
    folder = path.join(root, 'linux-x64');
    archives = path.join(root, 'archives');
  });

  afterEach(() => {
    fs.rmSync(root, { recursive: true, force: true });
  });

  test('downloads, verifies SHA-256, caches archive, copies program and directories, and skips on subsequent runs', async () => {
    let calls = 0;
    const download = () => {
      calls++;
      return Promise.resolve(asset);
    };

    assert.strictEqual(
      await ensureExifTool({
        folder,
        archives,
        target: 'linux-x64',
        packages,
        download,
        wait: noWait,
        unpack: unpackInto,
      }),
      'fetched',
    );
    assert.strictEqual(calls, 1);
    assert.deepStrictEqual(
      fs.readdirSync(folder).toSorted((a, b) => a.localeCompare(b)),
      ['.sha256', 'exiftool', 'lib', 'LICENSE'],
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'lib', 'ExifTool.pm'), 'utf8'),
      'module',
    );

    assert.strictEqual(
      await ensureExifTool({
        folder,
        archives,
        target: 'linux-x64',
        packages,
        download: refused,
        wait: noWait,
        unpack: unpackInto,
      }),
      'present',
    );
  });

  test('re-unpacks from cached archive without downloading when target folder is removed', async () => {
    assert.strictEqual(
      await ensureExifTool({
        folder,
        archives,
        target: 'linux-x64',
        packages,
        download: () => Promise.resolve(asset),
        wait: noWait,
        unpack: unpackInto,
      }),
      'fetched',
    );
    fs.rmSync(folder, { recursive: true, force: true });
    assert.strictEqual(
      await ensureExifTool({
        folder,
        archives,
        target: 'linux-x64',
        packages,
        download: refused,
        wait: noWait,
        unpack: unpackInto,
      }),
      'unpacked',
    );
    assert.ok(fs.existsSync(path.join(folder, 'exiftool')));
  });

  test('rejects mismatched SHA-256 and returns unsupported for unknown platforms', async () => {
    await assert.rejects(
      ensureExifTool({
        folder,
        archives,
        target: 'linux-x64',
        packages,
        download: () => Promise.resolve(new TextEncoder().encode('tampered')),
        wait: noWait,
        unpack: unpackInto,
      }),
      /SHA-256/,
    );
    assert.strictEqual(
      await ensureExifTool({
        folder,
        archives,
        target: 'freebsd-x64',
        packages,
        download: refused,
        wait: noWait,
        unpack: unpackInto,
      }),
      'unsupported',
    );
  });

  test('resolves Windows System32 tar.exe on win32 and bare tar on POSIX', () => {
    assert.strictEqual(
      tarCommandOf('win32', { SystemRoot: 'C:\\Windows' }),
      'C:\\Windows\\System32\\tar.exe',
    );
    assert.strictEqual(
      tarCommandOf('win32', { SYSTEMROOT: 'D:\\Win' }),
      'D:\\Win\\System32\\tar.exe',
    );
    assert.strictEqual(
      tarCommandOf('win32', {}),
      'C:\\Windows\\System32\\tar.exe',
    );
    assert.strictEqual(tarCommandOf('linux', {}), 'tar');
    assert.strictEqual(tarCommandOf('darwin', {}), 'tar');
  });
});
