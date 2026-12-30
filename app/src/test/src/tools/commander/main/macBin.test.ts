import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { macBin } from '../../../../../tools/commander/main/macBin';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('macOS Trash', () => {
  let root = '';

  beforeEach(() => {
    root = tempFolder('mac-bin');
  });

  afterEach(() => {
    removeFolder(root);
  });

  test('ignores .DS_Store when counting, combines external volume trashes, skips symlinked volumes, and deletes .DS_Store once empty', async () => {
    const home = path.join(root, 'home');
    const homeTrash = path.join(home, '.Trash');
    const volumes = path.join(root, 'Volumes');
    const external = path.join(volumes, 'Backup');
    const externalTrash = path.join(external, '.Trashes', '501');
    const bootTarget = path.join(root, 'boot-target');
    const bootTrash = path.join(bootTarget, '.Trashes', '501');
    fs.mkdirSync(homeTrash, { recursive: true });
    fs.mkdirSync(externalTrash, { recursive: true });
    fs.mkdirSync(bootTrash, { recursive: true });

    fs.writeFileSync(path.join(homeTrash, '.DS_Store'), Buffer.alloc(4096));
    fs.writeFileSync(path.join(homeTrash, 'photo.jpg'), Buffer.alloc(120));
    const folder = path.join(homeTrash, 'docs');
    fs.mkdirSync(folder);
    fs.writeFileSync(path.join(folder, 'a.txt'), Buffer.alloc(80));
    fs.writeFileSync(path.join(externalTrash, 'movie.mov'), Buffer.alloc(500));
    const bootKeep = path.join(bootTrash, 'ignored.txt');
    fs.writeFileSync(bootKeep, 'skip symlinked volume');
    try {
      fs.symlinkSync(
        bootTarget,
        path.join(volumes, 'Macintosh HD'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    } catch {
      fs.rmSync(bootKeep);
    }

    const finderScripts: string[] = [];
    const bin = macBin({
      home,
      uid: 501,
      volumesRoot: volumes,
      runFinder: (script) => {
        finderScripts.push(script);
        return Promise.resolve('0');
      },
    });

    assert.deepStrictEqual(await bin.query(), {
      items: 3,
      bytes: 700,
      volumes: [
        { location: '/', items: 2, bytes: 200 },
        { location: external, items: 1, bytes: 500 },
      ],
    });
    assert.deepStrictEqual(finderScripts, []);

    assert.deepStrictEqual(await bin.empty(), {
      remaining: { items: 0, bytes: 0, volumes: [] },
    });
    assert.deepStrictEqual(fs.readdirSync(homeTrash), []);
    assert.deepStrictEqual(fs.readdirSync(externalTrash), []);
    assert.deepStrictEqual(finderScripts, []);
    if (fs.existsSync(path.join(volumes, 'Macintosh HD'))) {
      assert.strictEqual(fs.existsSync(bootKeep), true);
    }
  });

  test('never follows symlinks inside ~/.Trash or a symlinked ~/.Trash directory itself', async () => {
    const home = path.join(root, 'home');
    const homeTrash = path.join(home, '.Trash');
    const outside = path.join(root, 'outside');
    fs.mkdirSync(homeTrash, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    const precious = path.join(outside, 'keep.txt');
    fs.writeFileSync(precious, 'keep safe');
    try {
      fs.symlinkSync(
        outside,
        path.join(homeTrash, 'outside-link'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    } catch {
      return;
    }

    const bin = macBin({
      home,
      uid: 501,
      volumesRoot: path.join(root, 'missing-volumes'),
    });
    assert.deepStrictEqual(await bin.query(), {
      items: 1,
      bytes: 0,
      volumes: [{ location: '/', items: 1, bytes: 0 }],
    });
    assert.deepStrictEqual(await bin.empty(), {
      remaining: { items: 0, bytes: 0, volumes: [] },
    });
    assert.strictEqual(fs.existsSync(precious), true);

    const linkedHome = path.join(root, 'linked-home');
    fs.mkdirSync(linkedHome, { recursive: true });
    fs.symlinkSync(
      outside,
      path.join(linkedHome, '.Trash'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );
    const linkedBin = macBin({
      home: linkedHome,
      uid: 501,
      volumesRoot: path.join(root, 'missing-volumes'),
    });
    assert.deepStrictEqual(await linkedBin.query(), {
      items: 0,
      bytes: 0,
      volumes: [],
    });
    assert.deepStrictEqual(await linkedBin.empty(), {
      remaining: { items: 0, bytes: 0, volumes: [] },
    });
    assert.strictEqual(fs.existsSync(precious), true);
  });

  test('reports empty when only .DS_Store is inside ~/.Trash', async () => {
    const home = path.join(root, 'home');
    const homeTrash = path.join(home, '.Trash');
    fs.mkdirSync(homeTrash, { recursive: true });
    fs.writeFileSync(path.join(homeTrash, '.DS_Store'), Buffer.alloc(2048));

    const bin = macBin({
      home,
      uid: 501,
      volumesRoot: path.join(root, 'missing-volumes'),
    });
    assert.deepStrictEqual(await bin.query(), {
      items: 0,
      bytes: 0,
      volumes: [],
    });
  });

  test('falls back to Finder via osascript on EPERM, guards empty trash, settles async draining, and stops once locked counts stabilize', async () => {
    const home = path.join(root, 'home');
    const homeTrash = path.join(home, '.Trash');
    fs.mkdirSync(homeTrash, { recursive: true });
    const blocked = (folder: string) =>
      folder === homeTrash
        ? Promise.reject(
            Object.assign(new Error('Operation not permitted'), {
              code: 'EPERM',
            }),
          )
        : fs.promises.readdir(folder, { withFileTypes: true });

    const drainingCounts = ['7', '3', '1', '0'];
    const scripts: string[] = [];
    const drainingBin = macBin({
      home,
      uid: 501,
      volumesRoot: path.join(root, 'missing-volumes'),
      readEntries: blocked,
      pollMillis: 0,
      settleTimeoutMillis: 1_000,
      runFinder: (script) => {
        scripts.push(script);
        if (script.includes('empty trash')) {
          assert.match(script, /if \(count of items of trash\) > 0 then/);
          return Promise.resolve('');
        }
        return Promise.resolve(drainingCounts.shift() ?? '0');
      },
    });

    assert.deepStrictEqual(await drainingBin.query(), {
      items: 7,
      bytes: undefined,
      volumes: [],
    });
    assert.deepStrictEqual(await drainingBin.empty(), {
      remaining: { items: 0, bytes: undefined, volumes: [] },
    });
    assert.strictEqual(scripts.length, 5);

    let lockedPolls = 0;
    const lockedBin = macBin({
      home,
      uid: 501,
      volumesRoot: path.join(root, 'missing-volumes'),
      readEntries: blocked,
      pollMillis: 0,
      settleTimeoutMillis: 5_000,
      runFinder: (script) => {
        if (script.includes('empty trash')) {
          return Promise.resolve('');
        }
        lockedPolls += 1;
        return Promise.resolve('2');
      },
    });
    assert.deepStrictEqual(await lockedBin.empty(), {
      remaining: { items: 2, bytes: undefined, volumes: [] },
    });
    assert.strictEqual(lockedPolls, 4);
  });

  test('propagates Finder authorization errors and rejects malformed Finder counts', async () => {
    const home = path.join(root, 'home');
    const homeTrash = path.join(home, '.Trash');
    fs.mkdirSync(homeTrash, { recursive: true });
    const blocked = (folder: string) =>
      folder === homeTrash
        ? Promise.reject(
            Object.assign(new Error('Operation not permitted'), {
              code: 'EPERM',
            }),
          )
        : fs.promises.readdir(folder, { withFileTypes: true });

    const denied = macBin({
      home,
      uid: 501,
      volumesRoot: path.join(root, 'missing-volumes'),
      readEntries: blocked,
      runFinder: () =>
        Promise.reject(
          new Error('Not authorized to send Apple events to Finder.'),
        ),
    });
    await assert.rejects(
      () => denied.query(),
      /Not authorized to send Apple events to Finder/,
    );

    const malformed = macBin({
      home,
      uid: 501,
      volumesRoot: path.join(root, 'missing-volumes'),
      readEntries: blocked,
      runFinder: () => Promise.resolve('missing value'),
    });
    await assert.rejects(
      () => malformed.query(),
      /Unexpected Finder trash count/,
    );
  });
});
