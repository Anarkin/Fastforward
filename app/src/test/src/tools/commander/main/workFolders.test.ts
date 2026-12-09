import { brand } from '../../../../../lib/shared/brand';
import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import {
  markCopy,
  removed,
  workFolders,
} from '../../../../../tools/commander/main/workFolders';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('The work folders of archives', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('work-folders');
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(folder);
  });

  test('keeps the work folders of each run of the app apart, clearing its own as it quits and those of runs ended as it starts, but none of a run still quitting, as a quitting run deleted what the next took out', async () => {
    const root = path.join(folder, 'archives');
    const alive = new Set([100, 200]);
    const ours = workFolders(root, 200, (pid) => alive.has(pid));
    const quitting = workFolders(root, 100, (pid) => alive.has(pid));
    const ended = workFolders(root, 300, (pid) => alive.has(pid));
    const [mine, theirs, gone] = await Promise.all(
      [ours, quitting, ended].map((each) => each.next()),
    );
    fs.mkdirSync(path.join(root, 'not a run'));

    await ours.clearEnded();
    assert.deepStrictEqual(
      [mine, theirs, gone].map((each) => fs.existsSync(each)),
      [true, true, false],
    );
    await ours.clear();
    assert.deepStrictEqual(
      [mine, theirs].map((each) => fs.existsSync(each)),
      [false, true],
    );
    assert.ok(fs.existsSync(path.join(root, 'not a run')));
  });

  test('keeps the copy of a file of an archive opened in another app as it quits, as the app may still save into it, and on the next start deletes it only while it is as it was put back or taken out, keeping one changed since and telling of it once, after a crash too', async () => {
    const root = path.join(folder, 'archives');
    const alive = new Set<number>([200]);
    const ours = workFolders(root, 200, (pid) => alive.has(pid));
    const plain = await ours.next();
    const [same, changed] = await Promise.all([ours.next(), ours.next()]);
    const copyIn = async (work: string, text: string) => {
      const copy = path.join(work, 'notes.txt');
      fs.writeFileSync(copy, text);
      await markCopy(work, copy, path.join(folder, 'a.zip'), 'docs/notes.txt');
      return copy;
    };
    await copyIn(same, 'as taken out');
    const edited = await copyIn(changed, 'as taken out');

    await ours.clear();
    assert.deepStrictEqual(
      [plain, same, changed].map((each) => fs.existsSync(each)),
      [false, true, true],
    );
    fs.writeFileSync(edited, 'saved after the app quit, a longer text');
    alive.delete(200);
    const next = workFolders(root, 300, (pid) => alive.has(pid));

    assert.deepStrictEqual(await next.clearEnded(), [
      {
        copy: edited,
        archive: path.join(folder, 'a.zip'),
        name: 'docs/notes.txt',
      },
    ]);
    assert.deepStrictEqual(
      [same, changed].map((each) => fs.existsSync(each)),
      [false, true],
    );
    assert.strictEqual(fs.existsSync(`${same}.${brand.slug}-copy.json`), false);
    assert.deepStrictEqual(await next.clearEnded(), []);
    assert.ok(fs.existsSync(edited));
  });

  test('keeps the copy of a file from a subfolder of an archive, taken out with its folders, as it keeps one from the root, as its mark beside it was never read and the copy was deleted at quit', async () => {
    const root = path.join(folder, 'archives');
    const alive = new Set<number>([200]);
    const ours = workFolders(root, 200, (pid) => alive.has(pid));
    const work = await ours.next();
    fs.mkdirSync(path.join(work, 'docs'));
    const copy = path.join(work, 'docs', 'notes.txt');
    fs.writeFileSync(copy, 'as taken out');
    await markCopy(work, copy, path.join(folder, 'a.zip'), 'docs/notes.txt');

    await ours.clear();
    assert.ok(fs.existsSync(copy));
    fs.writeFileSync(copy, 'saved after the app quit, a longer text');
    alive.delete(200);

    assert.deepStrictEqual(
      await workFolders(root, 300, (pid) => alive.has(pid)).clearEnded(),
      [{ copy, archive: path.join(folder, 'a.zip'), name: 'docs/notes.txt' }],
    );
    assert.ok(fs.existsSync(copy));
  });

  test('removes read-only files and folders without following symlinks or recursing into mounted folders', async () => {
    const work = path.join(folder, 'work');
    const nested = path.join(work, 'sub');
    const locked = path.join(nested, 'locked.txt');
    const mounted = path.join(work, 'mounted');
    const onMount = path.join(mounted, 'on-volume.txt');
    const outside = path.join(folder, 'outside');
    fs.mkdirSync(nested, { recursive: true });
    fs.mkdirSync(mounted);
    fs.mkdirSync(outside);
    fs.writeFileSync(locked, 'locked');
    fs.chmodSync(locked, 0o444);
    fs.writeFileSync(onMount, 'on volume');
    fs.writeFileSync(path.join(outside, 'kept.txt'), 'kept');
    fs.symlinkSync(outside, path.join(work, 'link'), 'junction');
    if (process.platform !== 'win32') {
      fs.chmodSync(nested, 0o555);
    }

    const unlink = fs.promises.unlink.bind(fs.promises);
    if (process.platform === 'win32') {
      vi.spyOn(fs.promises, 'unlink').mockImplementation(async (file) => {
        if ((fs.lstatSync(String(file)).mode & 0o200) === 0) {
          throw Object.assign(new Error('EPERM: operation not permitted'), {
            code: 'EPERM',
          });
        }
        return unlink(file);
      });
    }

    await removed(work, async (item) => item === mounted);

    vi.restoreAllMocks();
    assert.strictEqual(fs.existsSync(locked), false);
    assert.strictEqual(fs.existsSync(nested), false);
    assert.strictEqual(fs.existsSync(path.join(work, 'link')), false);
    assert.strictEqual(fs.readFileSync(onMount, 'utf8'), 'on volume');
    assert.strictEqual(
      fs.readFileSync(path.join(outside, 'kept.txt'), 'utf8'),
      'kept',
    );
  });

  test('does not overwrite an extracted file named after the copy mark and ignores a spoofed copy mark inside an extracted work folder', async () => {
    const root = path.join(folder, 'archives');
    const alive = new Set<number>([200]);
    const ours = workFolders(root, 200, (pid) => alive.has(pid));
    const legitimate = await ours.next();
    const copy = path.join(legitimate, `.${brand.slug}-copy.json`);
    fs.writeFileSync(copy, '{"from":"archive"}');
    await markCopy(
      legitimate,
      copy,
      path.join(folder, 'a.zip'),
      `.${brand.slug}-copy.json`,
    );

    assert.strictEqual(fs.readFileSync(copy, 'utf8'), '{"from":"archive"}');

    const spoofed = await ours.next();
    const probeTarget =
      process.platform === 'win32'
        ? '\\\\attacker.invalid\\share\\probe.txt'
        : path.join(folder, 'outside.txt');
    fs.writeFileSync(path.join(folder, 'outside.txt'), 'secret');
    fs.writeFileSync(
      path.join(spoofed, `.${brand.slug}-copy.json`),
      JSON.stringify({
        copy: probeTarget,
        archive: path.join(folder, 'evil.zip'),
        name: 'probe.txt',
        stamp: 'different',
      }),
    );

    const statSpy = vi.spyOn(fs.promises, 'stat');
    const lstatSpy = vi.spyOn(fs.promises, 'lstat');
    await ours.clear();
    assert.strictEqual(fs.existsSync(spoofed), false);
    assert.strictEqual(fs.existsSync(legitimate), true);

    const crashed = workFolders(root, 201, () => false);
    const spoofedOnCrash = await crashed.next();
    fs.writeFileSync(
      path.join(spoofedOnCrash, `.${brand.slug}-copy.json`),
      JSON.stringify({
        copy: probeTarget,
        archive: path.join(folder, 'evil.zip'),
        name: 'probe.txt',
        stamp: 'different',
      }),
    );

    fs.writeFileSync(copy, '{"from":"archive","edited":true}');
    alive.delete(200);
    const next = workFolders(root, 300, (pid) => alive.has(pid));
    const kept = await next.clearEnded();

    assert.deepStrictEqual(kept, [
      {
        copy,
        archive: path.join(folder, 'a.zip'),
        name: `.${brand.slug}-copy.json`,
      },
    ]);
    assert.strictEqual(fs.existsSync(spoofedOnCrash), false);
    assert.deepStrictEqual(
      [...statSpy.mock.calls, ...lstatSpy.mock.calls].filter(
        ([file]) => String(file) === probeTarget,
      ),
      [],
    );
  });

  test('rejects sibling marks that point outside the work folder, through symlinks or mounts, or via symlinked runs without stating the target', async () => {
    const root = path.join(folder, 'archives');
    const outsideDir = path.join(folder, 'outside-dir');
    fs.mkdirSync(outsideDir);
    const outside = path.join(outsideDir, 'outside.txt');
    fs.writeFileSync(outside, 'secret');
    const probeTarget =
      process.platform === 'win32'
        ? '\\\\attacker.invalid\\share\\probe.txt'
        : outside;

    const ended = workFolders(root, 200, () => false);
    const escapedWork = await ended.next();
    fs.writeFileSync(
      `${escapedWork}.${brand.slug}-copy.json`,
      JSON.stringify({
        copy: probeTarget,
        archive: path.join(folder, 'evil.zip'),
        name: 'probe.txt',
        stamp: 'different',
      }),
    );

    const linkedWork = await ended.next();
    const linkedDir = path.join(linkedWork, 'sub');
    fs.symlinkSync(outsideDir, linkedDir, 'junction');
    fs.writeFileSync(
      `${linkedWork}.${brand.slug}-copy.json`,
      JSON.stringify({
        copy: path.join(linkedDir, 'outside.txt'),
        archive: path.join(folder, 'evil.zip'),
        name: 'sub/outside.txt',
        stamp: 'different',
      }),
    );

    const mountedWork = await ended.next();
    const mountedDir = path.join(mountedWork, 'Mounted');
    fs.mkdirSync(mountedDir);
    const mountedFile = path.join(mountedDir, 'outside.txt');
    fs.writeFileSync(mountedFile, 'volume file');
    const mountedMarkTarget =
      process.platform === 'win32'
        ? path.join(mountedWork, 'mounted', 'outside.txt')
        : mountedFile;
    fs.writeFileSync(
      `${mountedWork}.${brand.slug}-copy.json`,
      JSON.stringify({
        copy: mountedMarkTarget,
        archive: path.join(folder, 'evil.zip'),
        name: 'mounted/outside.txt',
        stamp: 'different',
      }),
    );

    const symlinkedWork = path.join(root, '200', 'work-symlink');
    fs.symlinkSync(outsideDir, symlinkedWork, 'junction');
    fs.writeFileSync(
      `${symlinkedWork}.${brand.slug}-copy.json`,
      JSON.stringify({
        copy: path.join(symlinkedWork, 'outside.txt'),
        archive: path.join(folder, 'evil.zip'),
        name: 'outside.txt',
        stamp: 'different',
      }),
    );

    const missingCopyWork = await ended.next();
    fs.writeFileSync(
      `${missingCopyWork}.${brand.slug}-copy.json`,
      JSON.stringify({
        copy: path.join(missingCopyWork, 'gone.txt'),
        archive: path.join(folder, 'a.zip'),
        name: 'gone.txt',
        stamp: '10:1',
      }),
    );

    const symlinkedMarkWork = await ended.next();
    const symlinkedMarkFile = path.join(symlinkedMarkWork, 'note.txt');
    fs.writeFileSync(symlinkedMarkFile, 'edited');
    const symlinkedMarkTarget = path.join(outsideDir, 'mark-target.json');
    fs.writeFileSync(
      symlinkedMarkTarget,
      JSON.stringify({
        copy: symlinkedMarkFile,
        archive: path.join(folder, 'a.zip'),
        name: 'note.txt',
        stamp: '1:1',
      }),
    );
    const symlinkedMark = `${symlinkedMarkWork}.${brand.slug}-copy.json`;
    if (process.platform !== 'win32') {
      fs.symlinkSync(symlinkedMarkTarget, symlinkedMark);
    } else {
      fs.symlinkSync(outsideDir, symlinkedMark, 'junction');
    }

    const symlinkedFileWork =
      process.platform !== 'win32' ? await ended.next() : undefined;
    const symlinkedFile =
      symlinkedFileWork === undefined
        ? undefined
        : path.join(symlinkedFileWork, 'link.txt');
    if (symlinkedFileWork !== undefined && symlinkedFile !== undefined) {
      fs.symlinkSync(outside, symlinkedFile);
      fs.writeFileSync(
        `${symlinkedFileWork}.${brand.slug}-copy.json`,
        JSON.stringify({
          copy: symlinkedFile,
          archive: path.join(folder, 'evil.zip'),
          name: 'link.txt',
          stamp: 'different',
        }),
      );
    }

    const symlinkedRun = path.join(root, '201');
    fs.symlinkSync(outsideDir, symlinkedRun, 'junction');

    const orphanMark = path.join(
      root,
      '200',
      `work-gone.${brand.slug}-copy.json`,
    );
    fs.writeFileSync(orphanMark, '{}');

    const realpath = fs.promises.realpath.bind(fs.promises);
    vi.spyOn(fs.promises, 'realpath').mockImplementation(async (item) => {
      if (
        String(item).toLowerCase() ===
        path.dirname(mountedMarkTarget).toLowerCase()
      ) {
        return outsideDir;
      }
      return realpath(item);
    });
    const statSpy = vi.spyOn(fs.promises, 'stat');
    const lstatSpy = vi.spyOn(fs.promises, 'lstat');
    const next = workFolders(root, 300, () => false);
    assert.deepStrictEqual(await next.clearEnded(), []);
    assert.strictEqual(fs.existsSync(escapedWork), false);
    assert.strictEqual(
      fs.existsSync(`${escapedWork}.${brand.slug}-copy.json`),
      false,
    );
    assert.strictEqual(fs.existsSync(linkedWork), false);
    assert.strictEqual(
      fs.existsSync(`${linkedWork}.${brand.slug}-copy.json`),
      false,
    );
    assert.strictEqual(fs.readFileSync(mountedFile, 'utf8'), 'volume file');
    assert.strictEqual(
      fs.existsSync(`${mountedWork}.${brand.slug}-copy.json`),
      false,
    );
    assert.strictEqual(fs.existsSync(symlinkedWork), false);
    assert.strictEqual(
      fs.existsSync(`${symlinkedWork}.${brand.slug}-copy.json`),
      false,
    );
    assert.strictEqual(fs.existsSync(missingCopyWork), false);
    assert.strictEqual(
      fs.existsSync(`${missingCopyWork}.${brand.slug}-copy.json`),
      false,
    );
    assert.strictEqual(fs.existsSync(symlinkedMarkWork), false);
    assert.strictEqual(fs.existsSync(symlinkedMark), false);
    if (symlinkedFileWork !== undefined) {
      assert.strictEqual(fs.existsSync(symlinkedFileWork), false);
      assert.strictEqual(
        fs.existsSync(`${symlinkedFileWork}.${brand.slug}-copy.json`),
        false,
      );
    }
    assert.strictEqual(fs.existsSync(symlinkedRun), false);
    assert.strictEqual(fs.existsSync(orphanMark), false);
    assert.deepStrictEqual(fs.readdirSync(path.join(root, '200')), [
      path.basename(mountedWork),
    ]);
    assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'secret');
    assert.strictEqual(
      JSON.parse(fs.readFileSync(symlinkedMarkTarget, 'utf8')).told,
      undefined,
    );

    const quitting = workFolders(root, 400, () => true);
    const invalidOnQuit = await quitting.next();
    fs.writeFileSync(
      `${invalidOnQuit}.${brand.slug}-copy.json`,
      JSON.stringify({
        copy: probeTarget,
        archive: path.join(folder, 'evil.zip'),
        name: 'probe.txt',
        stamp: 'different',
      }),
    );
    const orphanOnQuit = path.join(
      root,
      '400',
      `work-orphan.${brand.slug}-copy.json`,
    );
    fs.writeFileSync(orphanOnQuit, '{}');
    await quitting.clear();
    assert.strictEqual(fs.existsSync(path.join(root, '400')), false);

    const symlinkedQuitRun = path.join(root, '401');
    fs.symlinkSync(outsideDir, symlinkedQuitRun, 'junction');
    await workFolders(root, 401, () => true).clear();
    assert.strictEqual(fs.existsSync(symlinkedQuitRun), false);
    assert.strictEqual(fs.readFileSync(outside, 'utf8'), 'secret');

    const writeOverLinkWork = await workFolders(root, 402, () => true).next();
    const writeOverCopy = path.join(writeOverLinkWork, 'safe.txt');
    fs.writeFileSync(writeOverCopy, 'safe');
    const writeOverMark = `${writeOverLinkWork}.${brand.slug}-copy.json`;
    const protectedTarget = path.join(outsideDir, 'untouched.json');
    fs.writeFileSync(protectedTarget, '{"untouched":true}');
    if (process.platform !== 'win32') {
      fs.symlinkSync(protectedTarget, writeOverMark);
    } else {
      fs.symlinkSync(outsideDir, writeOverMark, 'junction');
    }
    await markCopy(
      writeOverLinkWork,
      writeOverCopy,
      path.join(folder, 'a.zip'),
      'safe.txt',
    );
    assert.strictEqual(
      fs.readFileSync(protectedTarget, 'utf8'),
      '{"untouched":true}',
    );
    assert.strictEqual(fs.lstatSync(writeOverMark).isFile(), true);

    const forbidden = new Set([
      probeTarget,
      path.join(linkedDir, 'outside.txt'),
      mountedMarkTarget,
      mountedFile,
      path.join(symlinkedWork, 'outside.txt'),
    ]);
    assert.deepStrictEqual(
      [...statSpy.mock.calls, ...lstatSpy.mock.calls].filter(([file]) =>
        forbidden.has(String(file)),
      ),
      [],
    );
  });

  test('refuses to traverse cross-device mounts or unreadable realpath roots in removed(), while unlinking child link folders cleanly', async () => {
    const crossRoot = path.join(folder, 'cross-root');
    const crossMount = path.join(crossRoot, 'mount');
    const crossFile = path.join(crossMount, 'keep.txt');
    fs.mkdirSync(crossMount, { recursive: true });
    fs.writeFileSync(crossFile, 'keep');

    const unresolvableRoot = path.join(folder, 'unresolvable');
    const unresolvableFile = path.join(unresolvableRoot, 'stay.txt');
    fs.mkdirSync(unresolvableRoot, { recursive: true });
    fs.writeFileSync(unresolvableFile, 'stay');

    const linkRoot = path.join(folder, 'link-root');
    const emptyLink = path.join(linkRoot, 'vol-link');
    fs.mkdirSync(emptyLink, { recursive: true });

    const realLstat = fs.promises.lstat.bind(fs.promises);
    const lstatSpy = vi
      .spyOn(fs.promises, 'lstat')
      .mockImplementation(async (item) => {
        const stats = await realLstat(item);
        if (String(item) === crossMount) {
          Object.defineProperty(stats, 'dev', { value: stats.dev + 1 });
        }
        return stats;
      });

    const realRealpath = fs.promises.realpath.bind(fs.promises);
    vi.spyOn(fs.promises, 'realpath').mockImplementation(async (item) => {
      if (String(item) === unresolvableRoot) {
        throw new Error('EACCES');
      }
      return realRealpath(item);
    });

    await removed(crossRoot, () => Promise.resolve(false));
    assert.strictEqual(fs.readFileSync(crossFile, 'utf8'), 'keep');
    assert.deepStrictEqual(
      lstatSpy.mock.calls.filter(([file]) => String(file) === crossFile),
      [],
    );

    await removed(unresolvableRoot, () => Promise.resolve(false));
    assert.strictEqual(fs.readFileSync(unresolvableFile, 'utf8'), 'stay');

    await removed(linkRoot, (item) => Promise.resolve(item === emptyLink));
    assert.strictEqual(fs.existsSync(linkRoot), false);
  });
});
