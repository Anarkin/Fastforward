import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  listingWalker,
  walkFolders,
  type SizeRead,
  type SizeWalked,
} from '../../../../../tools/commander/main/sizeWalk';

const root = path.resolve('/', 'Downloads');
const at = (...names: string[]) => path.join(root, ...names);

function walked(
  rest: readonly string[] = [],
  more: Partial<SizeWalked> = {},
): SizeWalked {
  return { bytes: 0, unread: 0, unreadable: false, rest, ...more };
}

function clocked(
  found: Record<string, SizeRead | undefined>,
  millisEach: number,
) {
  let clock = 0;
  const read: string[] = [];
  return {
    read,
    reader: (each: string) => {
      read.push(each);
      clock += millisEach;
      return found[each];
    },
    now: () => clock,
  };
}

suite('A walk of folders', () => {
  test('reads folders, those under each first, until its time is up, telling the bytes and the folders it did not reach', async () => {
    const { read, reader, now } = clocked(
      {
        [at('a')]: { bytes: 1, folders: [at('a', 'x'), at('a', 'y')] },
        [at('a', 'x')]: { bytes: 2, folders: [] },
        [at('a', 'y')]: { bytes: 4, folders: [] },
        [at('b')]: { bytes: 8, folders: [] },
      },
      10,
    );

    const result = await walkFolders(
      { folders: [at('a'), at('b')], asked: false },
      reader,
      25,
      undefined,
      now,
    );

    assert.deepStrictEqual(read, [at('a'), at('a', 'x'), at('a', 'y')]);
    assert.deepStrictEqual(result, {
      bytes: 7,
      unread: 0,
      unreadable: false,
      rest: [at('b')],
    });
  });

  test('reads one folder at least, however little time it has', async () => {
    const { read, reader, now } = clocked(
      { [at('a')]: { bytes: 1, folders: [at('a', 'x')] } },
      10,
    );

    const result = await walkFolders(
      { folders: [at('a')], asked: true },
      reader,
      0,
      undefined,
      now,
    );

    assert.deepStrictEqual(read, [at('a')]);
    assert.deepStrictEqual(result.rest, [at('a', 'x')]);
  });

  test('tells a folder asked for that it could not read apart from the folders under one it could not read', async () => {
    const { reader, now } = clocked(
      { [at('a')]: { bytes: 1, folders: [at('a', 'locked')] } },
      1,
    );

    assert.deepStrictEqual(
      await walkFolders(
        { folders: [at('secret')], asked: true },
        reader,
        100,
        undefined,
        now,
      ),
      walked([], { unreadable: true }),
    );
    assert.deepStrictEqual(
      await walkFolders(
        { folders: [at('a')], asked: true },
        reader,
        100,
        undefined,
        now,
      ),
      walked([], { bytes: 1, unread: 1 }),
    );
  });

  test('reads no further folder once it is stopped', async () => {
    const stopping = new AbortController();
    const { read, now } = clocked({}, 1);

    const result = await walkFolders(
      { folders: [at('a'), at('b')], asked: false },
      (each) => {
        read.push(each);
        stopping.abort();
        return { bytes: 1, folders: [] };
      },
      100,
      stopping.signal,
      now,
    );

    assert.deepStrictEqual(read, [at('a')]);
    assert.deepStrictEqual(result.rest, [at('b')]);
  });

  test('skips bind-mount ancestor cycles within a walk and across split slices', async () => {
    const ids = new Map<string, string>([
      [root, '1:1'],
      [at('a'), '1:2'],
      [at('a', 'sub'), '1:3'],
      [at('a', 'sub', 'loop'), '1:2'],
    ]);
    const read: string[] = [];
    const reader = (each: string) => {
      read.push(each);
      if (read.length > 10) {
        return { bytes: 0, folders: [] };
      }
      if (each === at('a')) {
        return { bytes: 10, folders: [at('a', 'sub')] };
      }
      if (each === at('a', 'sub')) {
        return { bytes: 5, folders: [at('a', 'sub', 'loop')] };
      }
      return { bytes: 10, folders: [path.join(each, 'sub')] };
    };
    const folderId = (each: string) => ids.get(each);

    const single = await walkFolders(
      { folders: [at('a')], asked: true },
      reader,
      100,
      undefined,
      () => 0,
      folderId,
    );
    assert.deepStrictEqual(single, walked([], { bytes: 15 }));
    assert.deepStrictEqual(read, [at('a'), at('a', 'sub')]);

    read.length = 0;
    const split = await walkFolders(
      { folders: [at('a', 'sub', 'loop')], asked: false },
      reader,
      100,
      undefined,
      () => 0,
      folderId,
    );
    assert.deepStrictEqual(split, walked([], { bytes: 0 }));
    assert.deepStrictEqual(read, []);
  });

  test('reuses cached ancestor folder IDs across listingWalker steps', async () => {
    const calls = new Map<string, number>();
    const ids = new Map<string, string>([
      [root, '1:1'],
      [at('a'), '1:2'],
      [at('a', 'b'), '1:3'],
      [at('a', 'c'), '1:4'],
    ]);
    const walker = listingWalker(
      (each) =>
        Promise.resolve(
          each === at('a')
            ? [
                {
                  name: 'b',
                  folder: true,
                  link: false,
                  hidden: false,
                  size: undefined,
                  modified: 0,
                },
                {
                  name: 'c',
                  folder: true,
                  link: false,
                  hidden: false,
                  size: undefined,
                  modified: 0,
                },
              ]
            : [],
        ),
      (each) => {
        calls.set(each, (calls.get(each) ?? 0) + 1);
        return ids.get(each);
      },
    );
    const signal = new AbortController().signal;
    await walker.walk({ folders: [at('a')], asked: true }, signal);
    await walker.walk({ folders: [at('a', 'b')], asked: false }, signal);
    await walker.walk({ folders: [at('a', 'c')], asked: false }, signal);

    assert.strictEqual(calls.get(at('a')), 1);
    assert.strictEqual(calls.get(root), 1);
  });

  test('handles a directory with over 150,000 subdirectories without call-stack overflow', async () => {
    const many = Array.from({ length: 150_000 }, (_, index) =>
      at('huge', `d${index}`),
    );
    let clock = 0;
    const result = await walkFolders(
      { folders: [at('huge')], asked: true },
      () => {
        clock += 100;
        return { bytes: 0, folders: many };
      },
      50,
      undefined,
      () => clock,
    );
    assert.strictEqual(result.rest.length, 150_000);
    assert.strictEqual(result.rest[0], at('huge', 'd0'));
  });
});
