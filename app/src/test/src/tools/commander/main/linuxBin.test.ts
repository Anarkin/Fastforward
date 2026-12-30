import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  linuxBin,
  mountFor,
  parseDirectorySizes,
  parseProcMounts,
} from '../../../../../tools/commander/main/linuxBin';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Linux FreeDesktop Trash', () => {
  let root = '';

  beforeEach(() => {
    root = fs.realpathSync.native(tempFolder('linux-bin'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(root);
  });

  test('parses /proc/mounts, unescapes octal sequences, skips pseudo filesystems, and picks the longest matching mount', () => {
    const mounts = parseProcMounts(
      [
        'proc /proc proc rw 0 0',
        'sysfs /sys sysfs rw 0 0',
        '/dev/nvme0n1p2 / ext4 rw 0 0',
        '/dev/nvme0n1p3 /home ext4 rw 0 0',
        '/dev/sdb1 /media/user/My\\040Drive exfat rw 0 0',
        'portal /run/user/1000/doc fuse.portal rw 0 0',
      ].join('\n'),
    );
    assert.deepStrictEqual(mounts, ['/', '/home', '/media/user/My Drive']);
    assert.strictEqual(
      mountFor('/home/alice/.local/share/Trash', mounts),
      '/home',
    );
    assert.strictEqual(mountFor('/var/data/Trash', mounts), '/');
    assert.strictEqual(
      mountFor('/media/user/My Drive/.Trash-1000', mounts),
      '/media/user/My Drive',
    );
  });

  test('parses FreeDesktop directorysizes lines and skips malformed entries', () => {
    const parsed = parseDirectorySizes(
      [
        '4096 1700000000 my%20folder',
        'bad line',
        '-5 1700000000 negative',
        '100 1700000000 %E0%A4%A',
        '12345 1700000001 photos',
      ].join('\n'),
    );
    assert.deepStrictEqual(parsed.get('my folder'), {
      bytes: 4096,
      mtime: 1700000000,
    });
    assert.deepStrictEqual(parsed.get('photos'), {
      bytes: 12345,
      mtime: 1700000001,
    });
    assert.strictEqual(parsed.size, 2);
  });

  test('queries and empties home trash and per-mount trash directories, using directorysizes cache, falling back on mtime mismatch, and cleaning orphans', async () => {
    const home = path.join(root, 'home');
    const dataHome = path.join(home, '.local', 'share');
    const homeFiles = path.join(dataHome, 'Trash', 'files');
    const homeInfo = path.join(dataHome, 'Trash', 'info');
    fs.mkdirSync(homeFiles, { recursive: true });
    fs.mkdirSync(homeInfo, { recursive: true });

    fs.writeFileSync(path.join(homeFiles, 'note.txt'), 'hello');
    fs.writeFileSync(
      path.join(homeInfo, 'note.txt.trashinfo'),
      '[Trash Info]\nPath=/tmp/note.txt\n',
    );

    const nestedDir = path.join(homeFiles, 'project');
    fs.mkdirSync(nestedDir, { recursive: true });
    fs.writeFileSync(path.join(nestedDir, 'a.bin'), Buffer.alloc(10));
    const projectInfo = path.join(homeInfo, 'project.trashinfo');
    fs.writeFileSync(projectInfo, '[Trash Info]\nPath=/tmp/project\n');
    const infoMtime = Math.trunc(fs.lstatSync(projectInfo).mtimeMs / 1000);

    const staleDir = path.join(homeFiles, 'stale');
    fs.mkdirSync(staleDir, { recursive: true });
    fs.writeFileSync(path.join(staleDir, 'real.bin'), Buffer.alloc(42));
    fs.writeFileSync(
      path.join(homeInfo, 'stale.trashinfo'),
      '[Trash Info]\nPath=/tmp/stale\n',
    );
    fs.writeFileSync(
      path.join(dataHome, 'Trash', 'directorysizes'),
      `999 ${infoMtime} project\n777 123 stale\n`,
    );
    fs.writeFileSync(
      path.join(homeInfo, 'orphan.txt.trashinfo'),
      '[Trash Info]\nPath=/tmp/orphan.txt\n',
    );

    const mountDrive = path.join(root, 'mnt', 'data');
    const mountFiles = path.join(mountDrive, '.Trash-1000', 'files');
    const mountInfo = path.join(mountDrive, '.Trash-1000', 'info');
    fs.mkdirSync(mountFiles, { recursive: true });
    fs.mkdirSync(mountInfo, { recursive: true });
    fs.writeFileSync(path.join(mountFiles, 'video.mp4'), Buffer.alloc(200));
    fs.writeFileSync(
      path.join(mountInfo, 'video.mp4.trashinfo'),
      '[Trash Info]\nPath=video.mp4\n',
    );

    const homeMount = home.split(path.sep).join('/');
    const dataMount = mountDrive.split(path.sep).join('/');
    const bin = linuxBin({
      home,
      xdgDataHome: dataHome,
      uid: 1000,
      readMounts: () =>
        Promise.resolve(
          `/dev/sda1 ${homeMount} ext4 rw 0 0\n/dev/sdb1 ${dataMount} ext4 rw 0 0\n`,
        ),
    });

    const summary = await bin.query();
    assert.deepStrictEqual(summary, {
      items: 4,
      bytes: 5 + 999 + 42 + 200,
      volumes: [
        { location: homeMount, items: 3, bytes: 5 + 999 + 42 },
        { location: dataMount, items: 1, bytes: 200 },
      ],
    });

    const emptied = await bin.empty();
    assert.deepStrictEqual(emptied, {
      remaining: { items: 0, bytes: 0, volumes: [] },
    });
    assert.deepStrictEqual(fs.readdirSync(homeFiles), []);
    assert.deepStrictEqual(fs.readdirSync(homeInfo), []);
    assert.strictEqual(
      fs.existsSync(path.join(dataHome, 'Trash', 'directorysizes')),
      false,
    );
    assert.deepStrictEqual(fs.readdirSync(mountFiles), []);
    assert.deepStrictEqual(fs.readdirSync(mountInfo), []);
  });

  test('deduplicates bind-mounted trash directories sharing the same inode', async () => {
    const home = path.join(root, 'home');
    const mountReal = path.join(root, 'mnt', 'real');
    const mountAlias = path.join(root, 'mnt', 'alias');
    const realTrashFiles = path.join(mountReal, '.Trash-1000', 'files');
    const realTrashInfo = path.join(mountReal, '.Trash-1000', 'info');
    fs.mkdirSync(home, { recursive: true });
    fs.mkdirSync(realTrashFiles, { recursive: true });
    fs.mkdirSync(realTrashInfo, { recursive: true });
    fs.writeFileSync(path.join(realTrashFiles, 'only.bin'), Buffer.alloc(128));
    try {
      fs.symlinkSync(
        mountReal,
        mountAlias,
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    } catch {
      return;
    }

    const realMount = mountReal.split(path.sep).join('/');
    const aliasMount = mountAlias.split(path.sep).join('/');
    const bin = linuxBin({
      home,
      uid: 1000,
      readMounts: () =>
        Promise.resolve(
          `/dev/sdb1 ${realMount} ext4 rw 0 0\n/dev/sdb1 ${aliasMount} ext4 rw 0 0\n`,
        ),
    });
    assert.deepStrictEqual(await bin.query(), {
      items: 1,
      bytes: 128,
      volumes: [{ location: realMount, items: 1, bytes: 128 }],
    });
  });

  test('enforces real non-symlink directories for Trash, files, info, and shared .Trash', async () => {
    const home = path.join(root, 'home');
    const outside = path.join(root, 'outside');
    const dataHome = path.join(home, '.local', 'share');
    fs.mkdirSync(dataHome, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    const precious = path.join(outside, 'precious.txt');
    fs.writeFileSync(precious, 'do not delete');

    const trashDir = path.join(dataHome, 'Trash');
    fs.mkdirSync(trashDir, { recursive: true });
    try {
      fs.symlinkSync(
        outside,
        path.join(trashDir, 'files'),
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    } catch {
      return;
    }

    const sharedMount = path.join(root, 'mnt', 'shared');
    const sharedTarget = path.join(root, 'shared-target');
    fs.mkdirSync(sharedMount, { recursive: true });
    fs.mkdirSync(path.join(sharedTarget, '1000', 'files'), { recursive: true });
    const sharedPrecious = path.join(sharedTarget, '1000', 'files', 'keep.txt');
    fs.writeFileSync(sharedPrecious, 'keep');
    fs.symlinkSync(
      sharedTarget,
      path.join(sharedMount, '.Trash'),
      process.platform === 'win32' ? 'junction' : 'dir',
    );

    const sharedMountPosix = sharedMount.split(path.sep).join('/');
    const bin = linuxBin({
      home,
      xdgDataHome: dataHome,
      uid: 1000,
      readMounts: () =>
        Promise.resolve(`/dev/sdc1 ${sharedMountPosix} ext4 rw 0 0\n`),
    });

    assert.deepStrictEqual(await bin.query(), {
      items: 0,
      bytes: 0,
      volumes: [],
    });
    assert.deepStrictEqual(await bin.empty(), {
      remaining: { items: 0, bytes: 0, volumes: [] },
    });
    assert.strictEqual(fs.existsSync(precious), true);
    assert.strictEqual(fs.existsSync(sharedPrecious), true);

    if (process.platform !== 'win32') {
      const stickyMount = path.join(root, 'mnt', 'sticky');
      const stickyDotTrash = path.join(stickyMount, '.Trash');
      const stickyFiles = path.join(stickyDotTrash, '1000', 'files');
      fs.mkdirSync(stickyFiles, { recursive: true });
      fs.writeFileSync(path.join(stickyFiles, 'a.txt'), 'abc');

      fs.chmodSync(stickyDotTrash, 0o755);
      const stickyMountPosix = stickyMount.split(path.sep).join('/');
      const stickyBin = linuxBin({
        home: path.join(root, 'empty-home'),
        uid: 1000,
        readMounts: () =>
          Promise.resolve(`/dev/sdd1 ${stickyMountPosix} ext4 rw 0 0\n`),
      });
      assert.strictEqual((await stickyBin.query()).items, 0);

      fs.chmodSync(stickyDotTrash, 0o1777);
      assert.deepStrictEqual(await stickyBin.query(), {
        items: 1,
        bytes: 3,
        volumes: [{ location: stickyMountPosix, items: 1, bytes: 3 }],
      });
    }
  });

  test('keeps surviving .trashinfo and directorysizes on partial deletion while removing deleted items and orphans', async () => {
    const home = path.join(root, 'home');
    const trashDir = path.join(home, '.local', 'share', 'Trash');
    const filesDir = path.join(trashDir, 'files');
    const infoDir = path.join(trashDir, 'info');
    fs.mkdirSync(filesDir, { recursive: true });
    fs.mkdirSync(infoDir, { recursive: true });

    const stuckFile = path.join(filesDir, 'stuck.txt');
    const okFile = path.join(filesDir, 'ok.txt');
    const stuckInfo = path.join(infoDir, 'stuck.txt.trashinfo');
    const okInfo = path.join(infoDir, 'ok.txt.trashinfo');
    const orphanInfo = path.join(infoDir, 'orphan.txt.trashinfo');
    const dirSizes = path.join(trashDir, 'directorysizes');

    fs.writeFileSync(stuckFile, 'locked');
    fs.writeFileSync(okFile, 'gone');
    fs.writeFileSync(stuckInfo, '[Trash Info]\nPath=/tmp/stuck.txt\n');
    fs.writeFileSync(okInfo, '[Trash Info]\nPath=/tmp/ok.txt\n');
    fs.writeFileSync(orphanInfo, '[Trash Info]\nPath=/tmp/orphan.txt\n');
    fs.writeFileSync(dirSizes, '10 1000 dir\n');

    const realUnlink = fs.promises.unlink.bind(fs.promises);
    vi.spyOn(fs.promises, 'unlink').mockImplementation((target) => {
      if (String(target) === stuckFile) {
        return Promise.reject(
          Object.assign(new Error('resource busy'), { code: 'EBUSY' }),
        );
      }
      return realUnlink(target);
    });

    const bin = linuxBin({
      home,
      uid: 1000,
      readMounts: () => Promise.resolve(''),
    });
    const result = await bin.empty();
    assert.strictEqual(result.remaining?.items, 1);
    assert.strictEqual(result.remaining?.bytes, 6);
    assert.ok(result.failedReason !== undefined);
    assert.strictEqual(fs.existsSync(stuckFile), true);
    assert.strictEqual(fs.existsSync(stuckInfo), true);
    assert.strictEqual(fs.existsSync(dirSizes), true);
    assert.strictEqual(fs.existsSync(okFile), false);
    assert.strictEqual(fs.existsSync(okInfo), false);
    assert.strictEqual(fs.existsSync(orphanInfo), false);
  });

  test('never follows symlinks inside Trash when sizing or deleting', async () => {
    const home = path.join(root, 'home');
    const outside = path.join(root, 'outside');
    const homeFiles = path.join(home, '.local', 'share', 'Trash', 'files');
    const homeInfo = path.join(home, '.local', 'share', 'Trash', 'info');
    fs.mkdirSync(outside, { recursive: true });
    fs.mkdirSync(homeFiles, { recursive: true });
    fs.mkdirSync(homeInfo, { recursive: true });
    const precious = path.join(outside, 'keep.txt');
    fs.writeFileSync(precious, 'keep me safe');
    const link = path.join(homeFiles, 'outside-link');
    try {
      fs.symlinkSync(
        outside,
        link,
        process.platform === 'win32' ? 'junction' : 'dir',
      );
    } catch {
      return;
    }

    const bin = linuxBin({
      home,
      uid: 1000,
      readMounts: () => Promise.resolve(''),
    });
    const summary = await bin.query();
    assert.strictEqual(summary.items, 1);
    assert.strictEqual(summary.bytes, 0);

    const result = await bin.empty();
    assert.strictEqual(result.remaining?.items, 0);
    assert.strictEqual(fs.existsSync(precious), true);
    assert.strictEqual(fs.readFileSync(precious, 'utf8'), 'keep me safe');
  });

  test('returns an empty summary when Trash has never been created', async () => {
    const bin = linuxBin({
      home: path.join(root, 'fresh'),
      uid: 1000,
      readMounts: () => Promise.resolve(''),
    });
    assert.deepStrictEqual(await bin.query(), {
      items: 0,
      bytes: 0,
      volumes: [],
    });
  });
});
