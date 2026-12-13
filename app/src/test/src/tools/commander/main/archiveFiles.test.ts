import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test, vi } from 'vitest';
import { fs as appFs } from '../../../../../lib/main/files';
import {
  itemsAt,
  itemsNamed,
} from '../../../../../tools/commander/main/archiveFiles';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

function stubLinks(targets: ReadonlyMap<string, string>) {
  const realLstat = appFs.promises.lstat.bind(appFs.promises);
  const realReadlink = appFs.promises.readlink.bind(appFs.promises);
  const realRealpath = appFs.promises.realpath.bind(appFs.promises);
  const normalized = new Map(
    [...targets].map(([file, target]) => [path.resolve(file), target]),
  );
  const lstatSpy = vi
    .spyOn(appFs.promises, 'lstat')
    .mockImplementation(async (target, options) => {
      const stats =
        options?.bigint === true
          ? await realLstat(target, { bigint: true })
          : await realLstat(target);
      if (normalized.has(path.resolve(String(target)))) {
        return Object.assign(stats, {
          isSymbolicLink: () => true,
          isDirectory: () => false,
          isFile: () => false,
        });
      }
      return stats;
    });
  const readlinkSpy = vi
    .spyOn(appFs.promises, 'readlink')
    .mockImplementation(async (target) => {
      const mapped = normalized.get(path.resolve(String(target)));
      if (mapped !== undefined) {
        return mapped;
      }
      return realReadlink(target);
    });
  const resolveStubbed = async (
    target: fs.PathLike,
    seen = new Set<string>(),
  ): Promise<string> => {
    const resolved = path.resolve(String(target));
    const mapped = normalized.get(resolved);
    if (mapped !== undefined) {
      if (seen.has(resolved)) {
        throw Object.assign(new Error('ELOOP'), { code: 'ELOOP' });
      }
      seen.add(resolved);
      const dest = path.resolve(path.dirname(resolved), mapped);
      return resolveStubbed(dest, seen);
    }
    return realRealpath(target);
  };
  const realpathSpy = vi
    .spyOn(appFs.promises, 'realpath')
    .mockImplementation((target) => resolveStubbed(target));
  return () => {
    lstatSpy.mockRestore();
    readlinkSpy.mockRestore();
    realpathSpy.mockRestore();
  };
}

suite('Archive extracted item containment', () => {
  let folder: string;

  beforeEach(() => {
    folder = fs.realpathSync.native(tempFolder('archive-files'));
  });

  afterEach(() => {
    vi.restoreAllMocks();
    removeFolder(folder);
  });

  test('rejects depth-stripped leaf symlinks escaping the post-stripped root, dangling leaf symlinks, self-links, and Windows absolute/drive-relative targets, while allowing safe siblings and chains', async () => {
    const staging = path.join(folder, 'staging');
    const nested = path.join(staging, 'a', 'b', 'c');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(staging, 'secret.txt'), 'secret');
    const safeFile = path.join(nested, 'ok.txt');
    const escapingLink = path.join(nested, 'escape.txt');
    const danglingLink = path.join(nested, 'dangling.txt');
    const selfLink = path.join(nested, 'self');
    const absLink = path.join(nested, 'abs.txt');
    const rootRelLink = path.join(nested, 'root-rel.txt');
    const driveRelLink = path.join(nested, 'drive-rel.txt');
    const siblingLink = path.join(nested, 'good-link.txt');
    const chainedGoodLink = path.join(nested, 'chain-good.txt');
    const loopA = path.join(nested, 'loop-a');
    const loopB = path.join(nested, 'loop-b');
    for (const file of [
      safeFile,
      escapingLink,
      danglingLink,
      selfLink,
      absLink,
      rootRelLink,
      driveRelLink,
      siblingLink,
      chainedGoodLink,
      loopA,
      loopB,
    ]) {
      fs.writeFileSync(file, 'x');
    }

    const links = new Map<string, string>([
      [escapingLink, '../../../secret.txt'],
      [danglingLink, '.bashrc'],
      [selfLink, '.'],
      [absLink, path.join(staging, 'secret.txt')],
      [
        rootRelLink,
        process.platform === 'win32' ? '\\Windows\\win.ini' : '/etc/passwd',
      ],
      [driveRelLink, process.platform === 'win32' ? 'C:ok.txt' : '/tmp/x'],
      [siblingLink, 'ok.txt'],
      [chainedGoodLink, 'good-link.txt'],
      [loopA, 'loop-b'],
      [loopB, 'loop-a'],
    ]);
    const restore = stubLinks(links);
    try {
      const found = (await itemsAt(staging, 3)).toSorted();
      assert.deepStrictEqual(
        found,
        [chainedGoodLink, siblingLink, safeFile].toSorted(),
      );
    } finally {
      restore();
    }
  });

  test('rejects top-level symlinks traversing a rejected sibling directory or rejected sibling symlink', async () => {
    const staging = path.join(folder, 'staging');
    const nested = path.join(staging, 'a', 'b');
    const badDir = path.join(nested, 'bad-dir');
    fs.mkdirSync(badDir, { recursive: true });
    fs.writeFileSync(path.join(staging, 'secret.txt'), 'secret');
    const safeFile = path.join(nested, 'ok.txt');
    const evilInside = path.join(badDir, 'evil.txt');
    const sneakyViaDir = path.join(nested, 'sneaky-dir.txt');
    const badSiblingLink = path.join(nested, 'bad-link.txt');
    const chainViaBadLink = path.join(nested, 'chain-bad.txt');
    for (const file of [
      safeFile,
      evilInside,
      sneakyViaDir,
      badSiblingLink,
      chainViaBadLink,
    ]) {
      fs.writeFileSync(file, 'x');
    }

    const restore = stubLinks(
      new Map([
        [evilInside, '../../../secret.txt'],
        [sneakyViaDir, 'bad-dir/../ok.txt'],
        [badSiblingLink, '../b/ok.txt'],
        [chainViaBadLink, 'bad-link.txt'],
      ]),
    );
    try {
      const found = await itemsAt(staging, 2);
      assert.deepStrictEqual(found, [safeFile]);
    } finally {
      restore();
    }
  });

  test('rejects extracted directories containing escaping symlinks, junctions, symlink-hop escapes, or upward dangling links, while keeping internal relative and downward dangling symlinks', async () => {
    const staging = path.join(folder, 'staging');
    const nested = path.join(staging, 'a', 'b');
    const outside = path.join(folder, 'outside');
    fs.mkdirSync(staging, { recursive: true });
    fs.mkdirSync(outside, { recursive: true });
    fs.writeFileSync(path.join(staging, 'secret.txt'), 'secret');

    const badSub = path.join(nested, 'bad-sub');
    fs.mkdirSync(path.join(badSub, 'inner'), { recursive: true });
    const badLink = path.join(badSub, 'inner', 'escape.txt');
    fs.writeFileSync(badLink, '');

    const hopSub = path.join(nested, 'hop-sub');
    fs.mkdirSync(path.join(hopSub, 'deep', 'deeper'), { recursive: true });
    const hopBack = path.join(hopSub, 'deep', 'deeper', 'back');
    const hopEscape = path.join(hopSub, 'deep', 'deeper', 'escape.txt');
    fs.writeFileSync(hopBack, '');
    fs.writeFileSync(hopEscape, '');

    const danglingUpSub = path.join(nested, 'dangling-up');
    fs.mkdirSync(danglingUpSub, { recursive: true });
    const danglingUpLink = path.join(danglingUpSub, 'up.txt');
    fs.writeFileSync(danglingUpLink, '');

    const junctionSub = path.join(nested, 'junc-sub');
    fs.mkdirSync(junctionSub, { recursive: true });
    fs.symlinkSync(outside, path.join(junctionSub, 'out'), 'junction');

    const goodSub = path.join(nested, 'good-sub');
    fs.mkdirSync(path.join(goodSub, 'x'), { recursive: true });
    fs.mkdirSync(path.join(goodSub, 'y'), { recursive: true });
    fs.writeFileSync(path.join(goodSub, 'y', 'file.txt'), 'ok');
    const internalLink = path.join(goodSub, 'x', 'link.txt');
    const internalDangling = path.join(goodSub, 'x', 'missing-link.txt');
    fs.writeFileSync(internalLink, '');
    fs.writeFileSync(internalDangling, '');

    const linkToBadDir = path.join(nested, 'alias-bad');
    fs.writeFileSync(linkToBadDir, '');

    const restore = stubLinks(
      new Map([
        [badLink, '../../../secret.txt'],
        [hopBack, '..'],
        [hopEscape, 'back/../../secret.txt'],
        [danglingUpLink, 'missing/../../secret.txt'],
        [internalLink, '../y/file.txt'],
        [internalDangling, '../y/not-there.txt'],
        [linkToBadDir, 'bad-sub'],
      ]),
    );
    try {
      const found = await itemsAt(staging, 2);
      assert.deepStrictEqual(found, [goodSub]);
    } finally {
      restore();
    }
  });

  test('rejects top-level symlinks, unsafe directories, empty segments, and Windows drive segments in itemsNamed while keeping safe matches', async () => {
    const staging = path.join(folder, 'staging');
    const nested = path.join(staging, 'a', 'b');
    fs.mkdirSync(path.join(nested, 'bad-dir'), { recursive: true });
    fs.mkdirSync(path.join(nested, 'good-dir'), { recursive: true });
    fs.writeFileSync(path.join(staging, 'secret.txt'), 'secret');
    const safeFile = path.join(nested, 'ok.txt');
    const leafLink = path.join(nested, 'leaf-link.txt');
    const badNested = path.join(nested, 'bad-dir', 'out.txt');
    const goodNested = path.join(nested, 'good-dir', 'inside.txt');
    fs.writeFileSync(safeFile, 'ok');
    fs.writeFileSync(leafLink, '');
    fs.writeFileSync(badNested, '');
    fs.writeFileSync(goodNested, 'ok');

    const restore = stubLinks(
      new Map([
        [leafLink, 'ok.txt'],
        [badNested, '../../../secret.txt'],
      ]),
    );
    try {
      const requested: (readonly string[])[] = [
        ['a', 'b', 'ok.txt'],
        ['a', 'b', 'leaf-link.txt'],
        ['a', 'b', 'bad-dir'],
        ['a', 'b', 'good-dir'],
        ['a', ''],
        ...(process.platform === 'win32'
          ? [
              ['a', 'C:'],
              ['a', 'b', 'C:ok.txt'],
            ]
          : []),
      ];
      const found = await itemsNamed(staging, requested);
      assert.deepStrictEqual(found, [safeFile, path.join(nested, 'good-dir')]);
    } finally {
      restore();
    }
  });

  test('keeps folders whose links lead into each other, as a package of Node.js taken out of its archive lost its whole bin folder, but neither of two once one of them leads outside', async () => {
    const staging = path.join(folder, 'staging');
    const nested = path.join(staging, 'node');
    const bin = path.join(nested, 'bin');
    const lib = path.join(nested, 'lib');
    const share = path.join(nested, 'share');
    for (const each of [bin, lib, share]) {
      fs.mkdirSync(each, { recursive: true });
    }
    fs.writeFileSync(path.join(folder, 'secret.txt'), 'secret');
    fs.writeFileSync(path.join(lib, 'npm.js'), 'npm');
    const npm = path.join(bin, 'npm');
    const docs = path.join(share, 'docs');
    const back = path.join(lib, 'back');
    for (const each of [npm, docs, back]) {
      fs.writeFileSync(each, '');
    }
    for (const [backTo, kept, left] of [
      ['../bin', [bin, lib, share], []],
      ['../../../secret.txt', [], ['bin', 'lib', 'share']],
    ] as const) {
      const restore = stubLinks(
        new Map([
          [npm, '../lib/npm.js'],
          [docs, '../bin/npm'],
          [back, backTo],
        ]),
      );
      const leftOut: string[] = [];
      try {
        const found = await itemsAt(staging, 1, (name) => leftOut.push(name));
        assert.deepStrictEqual(found.toSorted(), [...kept].toSorted());
        assert.deepStrictEqual(leftOut.toSorted(), [...left].toSorted());
      } finally {
        restore();
      }
    }
  });
});
