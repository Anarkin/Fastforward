import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { plainOf } from '../../../../../lib/shared/sentences';
import {
  batchRenameFailureNotice,
  executeBatchRename,
  invertedPairs,
} from '../../../../../tools/commander/main/batchRename';
import { remapRelative } from '../../../../../tools/commander/shared/renamePaths';
import { renameUnlessTaken } from '../../../../../tools/commander/main/renaming';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('executeBatchRename', () => {
  let folder: string;

  beforeEach(() => {
    folder = tempFolder('batch-rename');
  });

  afterEach(() => {
    removeFolder(folder);
  });

  test('handles chains, swaps, case-only renames, and full Undo cleanly', async () => {
    fs.writeFileSync(path.join(folder, '1.txt'), 'one');
    fs.writeFileSync(path.join(folder, '2.txt'), 'two');
    fs.writeFileSync(path.join(folder, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(folder, 'b.txt'), 'beta');
    fs.writeFileSync(path.join(folder, 'Photo.JPG'), 'pic');

    const result = await executeBatchRename(folder, [
      { from: '1.txt', to: '2.txt' },
      { from: '2.txt', to: '3.txt' },
      { from: 'a.txt', to: 'b.txt' },
      { from: 'b.txt', to: 'a.txt' },
      { from: 'Photo.JPG', to: 'photo.jpg' },
    ]);
    assert.deepStrictEqual(result.failed, []);
    assert.strictEqual(result.completed.length, 5);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '2.txt'), 'utf8'),
      'one',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '3.txt'), 'utf8'),
      'two',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'b.txt'), 'utf8'),
      'alpha',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'),
      'beta',
    );
    assert.ok(fs.readdirSync(folder).includes('photo.jpg'));

    const undone = await executeBatchRename(
      folder,
      invertedPairs(result.completed),
    );
    assert.deepStrictEqual(undone.failed, []);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '1.txt'), 'utf8'),
      'one',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '2.txt'), 'utf8'),
      'two',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'),
      'alpha',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'b.txt'), 'utf8'),
      'beta',
    );
    assert.ok(fs.readdirSync(folder).includes('Photo.JPG'));
  });

  test('renames children before parent folders and undoes shallowest first cleanly', async () => {
    const sub = path.join(folder, 'old');
    fs.mkdirSync(sub);
    fs.writeFileSync(path.join(sub, 'item.txt'), 'data');

    const result = await executeBatchRename(
      folder,
      [
        { from: 'old', to: 'renamed' },
        {
          from: path.join('old', 'item.txt'),
          to: path.join('old', 'child.txt'),
        },
      ],
      { order: 'deepestFirst' },
    );
    assert.deepStrictEqual(result.failed, []);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'renamed', 'child.txt'), 'utf8'),
      'data',
    );

    const undone = await executeBatchRename(
      folder,
      invertedPairs(result.completed),
      { order: 'shallowestFirst' },
    );
    assert.deepStrictEqual(undone.failed, []);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'old', 'item.txt'), 'utf8'),
      'data',
    );
    assert.strictEqual(fs.existsSync(path.join(folder, 'renamed')), false);
  });

  test('unwinds chain and cycle rollbacks cleanly without stranding staging files when a commit fails', async () => {
    fs.writeFileSync(path.join(folder, '1.txt'), 'one');
    fs.writeFileSync(path.join(folder, '2.txt'), 'two');
    fs.writeFileSync(path.join(folder, '3.txt'), 'three');
    fs.writeFileSync(path.join(folder, '4.txt'), 'existing');

    const chainResult = await executeBatchRename(folder, [
      { from: '1.txt', to: '2.txt' },
      { from: '2.txt', to: '3.txt' },
      { from: '3.txt', to: '4.txt' },
    ]);

    assert.strictEqual(chainResult.completed.length, 0);
    assert.strictEqual(chainResult.failed.length, 3);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '1.txt'), 'utf8'),
      'one',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '2.txt'), 'utf8'),
      'two',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '3.txt'), 'utf8'),
      'three',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, '4.txt'), 'utf8'),
      'existing',
    );

    fs.writeFileSync(path.join(folder, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(folder, 'b.txt'), 'beta');
    fs.writeFileSync(path.join(folder, 'c.txt'), 'gamma');

    const cycleResult = await executeBatchRename(
      folder,
      [
        { from: 'a.txt', to: 'b.txt' },
        { from: 'b.txt', to: 'c.txt' },
        { from: 'c.txt', to: 'a.txt' },
      ],
      {
        rename: async (from, to) => {
          if (
            path.basename(from).endsWith('-a.txt') &&
            path.basename(to) === 'b.txt'
          ) {
            throw new Error('blocked destination');
          }
          await fs.promises.rename(from, to);
        },
      },
    );

    assert.strictEqual(cycleResult.completed.length, 0);
    assert.strictEqual(cycleResult.failed.length, 3);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'),
      'alpha',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'b.txt'), 'utf8'),
      'beta',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'c.txt'), 'utf8'),
      'gamma',
    );
    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.includes('.rename-stage-')),
      [],
    );
  });

  test('recovers stranded files visibly and reports them when cyclic or direct rollback targets stay blocked, and bounds staging names to 255 bytes', async () => {
    fs.writeFileSync(path.join(folder, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(folder, 'b.txt'), 'beta');
    fs.writeFileSync(path.join(folder, 'c.txt'), 'gamma');

    const blockedCycle = await executeBatchRename(
      folder,
      [
        { from: 'a.txt', to: 'b.txt' },
        { from: 'b.txt', to: 'c.txt' },
        { from: 'c.txt', to: 'a.txt' },
      ],
      {
        rename: async (from, to) => {
          if (path.basename(to) === 'b.txt') {
            throw new Error('EACCES: b.txt locked');
          }
          await fs.promises.rename(from, to);
        },
      },
    );

    assert.strictEqual(blockedCycle.completed.length, 0);
    assert.strictEqual(blockedCycle.failed.length, 3);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'a.txt'), 'utf8'),
      'alpha',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(folder, 'c.txt'), 'utf8'),
      'gamma',
    );
    assert.deepStrictEqual(
      fs
        .readdirSync(folder)
        .filter((name) => name.startsWith('.rename-stage-')),
      [],
    );
    const strandedEntries = blockedCycle.failed.filter(
      (item) => item.stranded !== undefined,
    );
    assert.strictEqual(strandedEntries.length, 1);
    const stranded = strandedEntries[0].stranded;
    assert.ok(stranded !== undefined);
    assert.strictEqual(path.basename(stranded).startsWith('.'), false);
    assert.strictEqual(
      fs.readFileSync(path.join(folder, stranded), 'utf8'),
      'beta',
    );
    assert.ok(
      plainOf(batchRenameFailureNotice('rename', blockedCycle)).includes(
        stranded,
      ),
    );
    assert.ok(
      plainOf(batchRenameFailureNotice('undo', blockedCycle)).includes(
        stranded,
      ),
    );
    assert.deepStrictEqual(blockedCycle.moved, [
      { from: 'b.txt', to: stranded },
    ]);

    const fallbackDir = path.join(folder, 'fallback');
    fs.mkdirSync(fallbackDir);
    fs.writeFileSync(path.join(fallbackDir, 'p.txt'), 'p-data');
    fs.writeFileSync(path.join(fallbackDir, 'q.txt'), 'q-data');
    const stuckResult = await executeBatchRename(
      fallbackDir,
      [
        { from: 'p.txt', to: 'q.txt' },
        { from: 'q.txt', to: 'p.txt' },
      ],
      {
        rename: async (from, to) => {
          if (
            path.basename(from).startsWith('.rename-stage-') &&
            (path.basename(to) === 'q.txt' ||
              path.basename(to).includes('-recovered-'))
          ) {
            throw new Error('EROFS');
          }
          await fs.promises.rename(from, to);
        },
      },
    );
    const stuckEntry = stuckResult.failed.find(
      (item) => item.stranded !== undefined,
    );
    assert.strictEqual(stuckEntry?.from, 'q.txt');
    const stuckStranded = stuckEntry?.stranded;
    assert.ok(stuckStranded !== undefined);
    assert.ok(stuckStranded.endsWith('-q.txt'), stuckStranded);
    assert.strictEqual(
      fs.readFileSync(path.join(fallbackDir, stuckStranded), 'utf8'),
      'q-data',
    );

    const directDir = path.join(folder, 'direct');
    fs.mkdirSync(directDir);
    fs.writeFileSync(path.join(directDir, '.env'), 'secret');
    fs.writeFileSync(path.join(directDir, 'y.txt'), 'yankee');
    const blockedDirect = await executeBatchRename(
      directDir,
      [
        { from: '.env', to: 'y.txt' },
        { from: 'y.txt', to: 'z.txt' },
      ],
      {
        rename: async (from, to) => {
          const toName = path.basename(to);
          if (
            from.includes('.rename-stage-') &&
            (toName === '.env' || toName === 'y.txt')
          ) {
            throw new Error('EEXIST: blocked');
          }
          await fs.promises.rename(from, to);
        },
      },
    );
    const directStranded = blockedDirect.failed.find(
      (item) => item.from === '.env',
    )?.stranded;
    assert.ok(directStranded !== undefined);
    assert.strictEqual(path.basename(directStranded).startsWith('.'), false);
    assert.strictEqual(
      fs.readFileSync(path.join(directDir, directStranded), 'utf8'),
      'secret',
    );

    const longDir = path.join(folder, 'long');
    fs.mkdirSync(longDir);
    const longA = `${'é'.repeat(120)}.txt`;
    const longB = `${'ü'.repeat(120)}.txt`;
    fs.writeFileSync(path.join(longDir, longA), 'long-a');
    fs.writeFileSync(path.join(longDir, longB), 'long-b');
    const seenNames: string[] = [];
    const longResult = await executeBatchRename(
      longDir,
      [
        { from: longA, to: longB },
        { from: longB, to: longA },
      ],
      {
        rename: async (from, to) => {
          seenNames.push(path.basename(from), path.basename(to));
          if (Buffer.byteLength(path.basename(to), 'utf8') > 255) {
            throw Object.assign(new Error('ENAMETOOLONG'), {
              code: 'ENAMETOOLONG',
            });
          }
          await fs.promises.rename(from, to);
        },
      },
    );
    assert.deepStrictEqual(longResult.failed, []);
    assert.strictEqual(longResult.completed.length, 2);
    assert.ok(
      seenNames.every((name) => Buffer.byteLength(name, 'utf8') <= 255),
    );
    assert.strictEqual(
      fs.readFileSync(path.join(longDir, longB), 'utf8'),
      'long-a',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(longDir, longA), 'utf8'),
      'long-b',
    );

    const shortLimitDir = path.join(folder, 'short-limit');
    fs.mkdirSync(shortLimitDir);
    const midA = `${'a'.repeat(125)}.txt`;
    const midB = `${'b'.repeat(125)}.txt`;
    fs.writeFileSync(path.join(shortLimitDir, midA), 'mid-a');
    fs.writeFileSync(path.join(shortLimitDir, midB), 'mid-b');
    const shortLimitResult = await executeBatchRename(
      shortLimitDir,
      [
        { from: midA, to: midB },
        { from: midB, to: midA },
      ],
      {
        rename: async (from, to) => {
          const base = path.basename(to);
          if (Buffer.byteLength(base, 'utf8') > 143) {
            throw Object.assign(new Error('ENAMETOOLONG'), {
              code: 'ENAMETOOLONG',
            });
          }
          if (base === midB) {
            throw new Error('EACCES: blocked');
          }
          await fs.promises.rename(from, to);
        },
      },
    );
    const shortStranded = shortLimitResult.failed.find(
      (item) => item.stranded !== undefined,
    )?.stranded;
    assert.ok(shortStranded !== undefined);
    assert.ok(Buffer.byteLength(shortStranded, 'utf8') <= 143);
    assert.strictEqual(
      fs.readFileSync(path.join(shortLimitDir, shortStranded), 'utf8'),
      'mid-b',
    );
  });

  test('preserves per-depth move grouping and updates stranded paths across parent folder renames and partial chain unwinds', async () => {
    const ancestorDir = path.join(folder, 'ancestor');
    const subDir = path.join(ancestorDir, 'sub');
    fs.mkdirSync(subDir, { recursive: true });
    fs.writeFileSync(path.join(subDir, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(subDir, 'b.txt'), 'beta');

    const ancestorResult = await executeBatchRename(
      ancestorDir,
      [
        { from: 'sub', to: 'renamed' },
        { from: path.join('sub', 'a.txt'), to: path.join('sub', 'b.txt') },
        { from: path.join('sub', 'b.txt'), to: path.join('sub', 'a.txt') },
      ],
      {
        order: 'deepestFirst',
        rename: async (from, to) => {
          if (path.basename(to) === 'b.txt') {
            throw new Error('EACCES: locked');
          }
          await fs.promises.rename(from, to);
        },
      },
    );
    const remappedStranded = ancestorResult.failed.find(
      (item) => item.stranded !== undefined,
    )?.stranded;
    assert.ok(remappedStranded !== undefined);
    assert.strictEqual(path.dirname(remappedStranded), 'renamed');
    assert.strictEqual(
      fs.readFileSync(path.join(ancestorDir, remappedStranded), 'utf8'),
      'beta',
    );
    assert.strictEqual(
      remapRelative(
        path.join('sub', 'b.txt'),
        ancestorResult.moved,
        process.platform,
      ),
      remappedStranded,
    );
    assert.strictEqual(
      remapRelative(
        path.join('sub', 'a.txt'),
        ancestorResult.moved,
        process.platform,
      ),
      path.join('renamed', 'a.txt'),
    );

    const partialDir = path.join(folder, 'partial-unwind');
    const nested = path.join(partialDir, 'sub');
    fs.mkdirSync(nested, { recursive: true });
    fs.writeFileSync(path.join(nested, 'a.txt'), 'alpha');
    fs.writeFileSync(path.join(nested, 'b.txt'), 'beta');
    fs.writeFileSync(path.join(nested, 'c.txt'), 'gamma');
    fs.writeFileSync(path.join(partialDir, 'x.txt'), 'xray');

    const partialResult = await executeBatchRename(
      partialDir,
      [
        { from: path.join('sub', 'a.txt'), to: path.join('sub', 'b.txt') },
        { from: path.join('sub', 'b.txt'), to: path.join('sub', 'c.txt') },
        { from: path.join('sub', 'c.txt'), to: path.join('sub', 'a.txt') },
        { from: 'x.txt', to: 'y.txt' },
      ],
      {
        order: 'deepestFirst',
        rename: async (from, to) => {
          if (
            path.basename(from).startsWith('.rename-stage-') &&
            path.basename(to) === 'b.txt'
          ) {
            throw new Error('EACCES: b locked');
          }
          if (
            path.basename(from) === 'c.txt' &&
            path.basename(to).startsWith('.rename-stage-') &&
            path.basename(to).endsWith('-b.txt')
          ) {
            throw new Error('EBUSY: c locked');
          }
          await renameUnlessTaken(from, to, process.platform);
        },
      },
    );
    const cStranded = partialResult.failed.find(
      (item) => item.from === path.join('sub', 'c.txt'),
    )?.stranded;
    assert.ok(cStranded !== undefined);
    assert.strictEqual(
      remapRelative(
        path.join('sub', 'b.txt'),
        partialResult.moved,
        process.platform,
      ),
      path.join('sub', 'c.txt'),
    );
    assert.strictEqual(
      remapRelative(
        path.join('sub', 'c.txt'),
        partialResult.moved,
        process.platform,
      ),
      cStranded,
    );
    assert.strictEqual(
      fs.readFileSync(path.join(partialDir, 'sub', 'c.txt'), 'utf8'),
      'beta',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(partialDir, cStranded), 'utf8'),
      'gamma',
    );
    assert.strictEqual(
      fs.readFileSync(path.join(partialDir, 'y.txt'), 'utf8'),
      'xray',
    );
  });

  test('skips descendant undo renames in shallowestFirst mode when a parent folder undo fails so unrelated files in a colliding target folder are untouched', async () => {
    const undoDir = path.join(folder, 'undo-parent-fail');
    const blockingA = path.join(undoDir, 'dirA');
    const renamedB = path.join(undoDir, 'dirB');
    fs.mkdirSync(blockingA, { recursive: true });
    fs.mkdirSync(renamedB, { recursive: true });
    fs.writeFileSync(path.join(blockingA, 'renamed.txt'), 'unrelated');
    fs.writeFileSync(path.join(renamedB, 'renamed.txt'), 'ours');

    const result = await executeBatchRename(
      undoDir,
      [
        { from: 'dirB', to: 'dirA' },
        {
          from: path.join('dirA', 'renamed.txt'),
          to: path.join('dirA', 'original.txt'),
        },
      ],
      { order: 'shallowestFirst' },
    );

    assert.strictEqual(result.completed.length, 0);
    assert.strictEqual(result.failed.length, 2);
    assert.strictEqual(
      fs.readFileSync(path.join(blockingA, 'renamed.txt'), 'utf8'),
      'unrelated',
    );
    assert.strictEqual(
      fs.existsSync(path.join(blockingA, 'original.txt')),
      false,
    );
  });
});
