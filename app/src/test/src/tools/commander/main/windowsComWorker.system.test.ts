import * as assert from 'node:assert';
import * as fs from 'node:fs';
import { createRequire } from 'node:module';
import * as os from 'node:os';
import * as path from 'node:path';
import { build } from 'esbuild';
import { afterAll, beforeAll, suite, test } from 'vitest';
import { windowsComThread } from '../../../../../tools/commander/main/windowsComThread';
import { waitFor } from '../../../../helpers/fixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

let built = '';

beforeAll(async () => {
  built = tempFolder('windows-com-worker');
  await build({
    entryPoints: {
      windowsComWorker: path.join(
        __dirname,
        '../../../../../tools/commander/main/windowsComWorker.ts',
      ),
    },
    bundle: true,
    platform: 'node',
    format: 'cjs',
    outdir: built,
    logLevel: 'silent',
  });
});

afterAll(() => {
  removeFolder(built);
});

suite('Bundled Windows STA COM worker', () => {
  test('runs known-folder and Google Drive overlay queries off the main thread and balances COM init/release on close', async () => {
    const eventsFile = path.join(built, 'events.log');
    const fakeKoffi = path.join(built, 'fake-koffi.cjs');
    fs.writeFileSync(eventsFile, '');
    fs.writeFileSync(
      fakeKoffi,
      `
const fs = require('node:fs');
const eventsFile = ${JSON.stringify(eventsFile)};
const record = (line) => fs.appendFileSync(eventsFile, line + '\\n');
let comDepth = 0;
const overlayObj = { kind: 'overlay' };
const vtable = { kind: 'vtable' };
const releaseFn = { kind: 'release' };
const isMemberFn = { kind: 'isMember' };
let binItems = 2;
let binBytes = 4096;

module.exports = {
  proto: (sig) => ({ sig }),
  decode: (ptr, offsetOrType) => {
    if (ptr === overlayObj) return vtable;
    if (ptr === vtable && offsetOrType === 16) return releaseFn;
    if (ptr === vtable && offsetOrType === 24) return isMemberFn;
    return null;
  },
  call: (fn, _proto, _self, file) => {
    if (fn === releaseFn) {
      record('release');
      return 0;
    }
    if (fn === isMemberFn) {
      record('isMember:' + file);
      if (file === 'throw') {
        throw new Error('overlay boom');
      }
      return String(file).endsWith('.gdoc') ? 0 : 1;
    }
    return 1;
  },
  load: (dll) => ({
    func: (sig) => {
      if (dll === 'ole32.dll' && sig.includes('CoInitializeEx')) {
        return () => {
          const prev = comDepth;
          comDepth += 1;
          record('coInit:' + comDepth);
          return prev === 0 ? 0 : 1;
        };
      }
      if (dll === 'ole32.dll' && sig.includes('CoUninitialize')) {
        return () => {
          comDepth -= 1;
          record('coUninit:' + comDepth);
        };
      }
      if (dll === 'ole32.dll' && sig.includes('CoCreateInstance')) {
        return (_clsid, _outer, _ctx, _iid, out) => {
          out[0] = overlayObj;
          record('coCreate');
          return 0;
        };
      }
      if (dll === 'ole32.dll' && sig.includes('CoTaskMemFree')) {
        return () => record('free');
      }
      if (dll === 'shell32.dll' && sig.includes('SHParseDisplayName')) {
        return (name, _ctx, out) => {
          if (name === 'shell:Windows') {
            out[0] = { pidl: 'C:\\\\Windows' };
            return 0;
          }
          return -1;
        };
      }
      if (dll === 'shell32.dll' && sig.includes('SHGetPathFromIDListEx')) {
        return (pidl, buf) => {
          buf.write(pidl.pidl + '\\0', 'utf16le');
          return 1;
        };
      }
      if (dll === 'kernel32.dll' && sig.includes('GetLogicalDrives')) {
        return () => 1 << 2;
      }
      if (dll === 'kernel32.dll' && sig.includes('GetDriveTypeW')) {
        return () => 3;
      }
      if (dll === 'kernel32.dll' && sig.includes('FormatMessageW')) {
        return () => 0;
      }
      if (dll === 'shell32.dll' && sig.includes('SHQueryRecycleBinW')) {
        return (_root, info) => {
          info.writeBigInt64LE(BigInt(binBytes), 8);
          info.writeBigInt64LE(BigInt(binItems), 16);
          return 0;
        };
      }
      if (dll === 'shell32.dll' && sig.includes('SHEmptyRecycleBinW')) {
        return () => {
          binItems = 0;
          binBytes = 0;
          return 0;
        };
      }
      throw new Error('Unexpected native call: ' + dll + ' ' + sig);
    },
  }),
};
`,
    );

    const thread = windowsComThread(built, fakeKoffi);
    assert.ok(thread !== undefined);
    assert.strictEqual(await thread.streamsFromGoogleDrive('G:\\a.gdoc'), true);
    assert.strictEqual(
      await thread.knownFolder('shell:Windows'),
      'C:\\Windows',
    );
    assert.strictEqual(await thread.knownFolder('shell:Missing'), undefined);
    assert.strictEqual(await thread.streamsFromGoogleDrive('throw'), false);
    assert.strictEqual(await thread.streamsFromGoogleDrive('C:\\b.txt'), false);
    assert.deepStrictEqual(await thread.queryRecycleBin(), {
      items: 2,
      bytes: 4096,
      volumes: [{ location: 'C:\\', items: 2, bytes: 4096 }],
    });
    assert.deepStrictEqual(await thread.emptyRecycleBin(), {
      remaining: { items: 0, bytes: 0, volumes: [] },
    });
    thread.close();
    await waitFor(
      () => fs.readFileSync(eventsFile, 'utf8').includes('coUninit:0'),
      'worker released COM and uninitialized apartment',
    );
    const lines = fs.readFileSync(eventsFile, 'utf8').trim().split('\n');
    assert.ok(lines.includes('coInit:1'));
    assert.ok(lines.includes('coInit:2'));
    assert.ok(lines.includes('coUninit:1'));
    assert.ok(lines.includes('free'));
    assert.ok(lines.includes('release'));
    assert.strictEqual(lines.at(-1), 'coUninit:0');

    if (process.platform === 'win32') {
      const sampleFile = path.join(built, 'sample.txt');
      fs.writeFileSync(sampleFile, 'local');
      const koffiPath = createRequire(__filename).resolve('koffi');
      const realThread = windowsComThread(built, koffiPath);
      assert.ok(realThread !== undefined);
      try {
        assert.strictEqual(
          await realThread.streamsFromGoogleDrive(sampleFile),
          false,
        );
        assert.deepStrictEqual(
          (
            await Promise.all([
              realThread.knownFolder('shell:Windows'),
              realThread.knownFolder('SHELL:PROFILE'),
              realThread.knownFolder('shell:AppsFolder'),
              realThread.knownFolder('shell:nowhere at all'),
            ])
          ).map((folder) => folder?.toLowerCase()),
          [
            process.env.SystemRoot?.toLowerCase(),
            os.homedir().toLowerCase(),
            undefined,
            undefined,
          ],
        );
        assert.strictEqual(
          await realThread.streamsFromGoogleDrive(sampleFile),
          false,
        );
        const liveBin = await realThread.queryRecycleBin();
        assert.ok(Number.isFinite(liveBin.items) && liveBin.items >= 0);
        assert.ok(
          liveBin.bytes !== undefined &&
            Number.isFinite(liveBin.bytes) &&
            liveBin.bytes >= 0,
        );
        assert.ok(Array.isArray(liveBin.volumes));
      } finally {
        realThread.close();
      }
    }
  });
});
