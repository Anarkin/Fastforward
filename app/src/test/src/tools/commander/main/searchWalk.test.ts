import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { plainSearch } from '../../../../../lib/shared/searchOptions';
import type { Entry } from '../../../../../tools/commander/shared/protocol';
import type { FileSearch } from '../../../../../tools/commander/shared/search';
import { walkSearch } from '../../../../../tools/commander/main/searchWalk';

const file = (name: string, extra: Partial<Entry> = {}): Entry => ({
  name,
  folder: false,
  link: false,
  hidden: false,
  size: 12,
  modified: 0,
  ...extra,
});

const dir = (name: string, extra: Partial<Entry> = {}): Entry => ({
  name,
  folder: true,
  link: false,
  hidden: false,
  size: undefined,
  modified: 0,
  ...extra,
});

suite('Walking folders for file search', () => {
  test('walks subfolders recursively, matches folders and files, skips hidden subtrees when hidden files are off, and skips online-only files during content search', async () => {
    const root = path.resolve('/tree');
    const sub = path.join(root, 'notes');
    const secret = path.join(root, '.secret');
    const tree = new Map<string, readonly Entry[]>([
      [
        root,
        [
          dir('notes'),
          dir('.secret', { hidden: true }),
          file('notes.txt'),
          file('cloud.txt', { online: true }),
        ],
      ],
      [sub, [file('draft-notes.md'), file('other.txt')]],
      [secret, [file('hidden-notes.txt')]],
    ]);

    const byName: FileSearch = {
      names: { query: 'notes', options: plainSearch },
      kind: 'all',
      subfolders: true,
      includeHidden: false,
      includeOnline: false,
    };
    const stepped = await walkSearch(
      {
        root,
        pending: [{ under: '', hidden: false }],
        search: byName,
        codePage: 'utf-8',
      },
      (folder) => tree.get(folder),
      () => 'none',
      1000,
    );
    assert.deepStrictEqual(
      stepped.folders.flatMap(({ under, entries }) =>
        entries.map((entry) => `${under}${entry.name}`),
      ),
      ['notes', 'notes.txt', `notes${path.sep}draft-notes.md`],
    );
    assert.strictEqual(stepped.walked, 2);
    assert.strictEqual(stepped.rest.length, 0);

    const readFiles: string[] = [];
    const byContent: FileSearch = {
      names: { query: '', options: plainSearch },
      contents: { query: 'hello', options: plainSearch },
      kind: 'all',
      subfolders: false,
      includeHidden: false,
      includeOnline: false,
    };
    const contentStep = await walkSearch(
      {
        root,
        pending: [{ under: '', hidden: false }],
        search: byContent,
        codePage: 'utf-8',
      },
      (folder) => tree.get(folder),
      (checked) => {
        readFiles.push(path.basename(checked));
        return path.basename(checked) === 'notes.txt' ? 'match' : 'none';
      },
      1000,
    );
    assert.deepStrictEqual(readFiles, ['notes.txt']);
    assert.strictEqual(contentStep.skippedOnline, 1);
    assert.deepStrictEqual(
      contentStep.folders.flatMap(({ entries }) => entries.map((e) => e.name)),
      ['notes.txt'],
    );

    const readWithOnline: string[] = [];
    const withOnline = await walkSearch(
      {
        root,
        pending: [{ under: '', hidden: false }],
        search: { ...byContent, includeOnline: true },
        codePage: 'utf-8',
      },
      (folder) => tree.get(folder),
      (checked) => {
        readWithOnline.push(path.basename(checked));
        return 'match';
      },
      1000,
    );
    assert.deepStrictEqual(readWithOnline, ['notes.txt', 'cloud.txt']);
    assert.strictEqual(withOnline.skippedOnline, 0);
    assert.deepStrictEqual(
      withOnline.folders.flatMap(({ entries }) => entries.map((e) => e.name)),
      ['notes.txt', 'cloud.txt'],
    );
  });

  test('streams mid-folder content search when the time budget runs out and resumes cleanly on the next step', async () => {
    const root = path.resolve('/flat');
    const entries = [file('a.txt'), file('b.txt'), file('c.txt')];
    let clock = 0;
    const search: FileSearch = {
      names: { query: '', options: plainSearch },
      contents: { query: 'hit', options: plainSearch },
      kind: 'all',
      subfolders: true,
      includeHidden: true,
      includeOnline: false,
    };
    const first = await walkSearch(
      {
        root,
        pending: [{ under: '', hidden: false }],
        search,
        codePage: 'utf-8',
      },
      () => entries,
      (checked) => {
        clock += 60;
        return path.basename(checked) === 'b.txt' ? 'none' : 'match';
      },
      50,
      undefined,
      () => clock,
    );
    assert.deepStrictEqual(
      first.folders.flatMap(({ entries: hits }) => hits.map((e) => e.name)),
      ['a.txt'],
    );
    assert.strictEqual(first.rest.length, 1);

    const second = await walkSearch(
      {
        root,
        pending: first.rest,
        search,
        codePage: 'utf-8',
      },
      () => entries,
      (checked) => (path.basename(checked) === 'b.txt' ? 'none' : 'match'),
      1000,
      undefined,
      () => 0,
    );
    assert.deepStrictEqual(
      second.folders.flatMap(({ entries: hits }) => hits.map((e) => e.name)),
      ['c.txt'],
    );
    assert.strictEqual(second.rest.length, 0);
  });

  test('stops walking and reports slow when either a name filter or content matcher reports a slow regex', async () => {
    const root = path.resolve('/slow');
    const entries = [file('a.txt'), file('b.txt')];
    const slowName = await walkSearch(
      {
        root,
        pending: [{ under: '', hidden: false }],
        search: {
          names: { query: '(a+)+b', options: { ...plainSearch, regex: true } },
          kind: 'all',
          subfolders: true,
          includeHidden: true,
          includeOnline: false,
        },
        codePage: 'utf-8',
      },
      () => entries,
      () => 'none',
      1000,
      undefined,
      undefined,
      undefined,
      undefined,
      () => 'slow',
    );
    assert.strictEqual(slowName.slow, true);
    assert.deepStrictEqual(slowName.rest, []);

    const slowContent = await walkSearch(
      {
        root,
        pending: [{ under: '', hidden: false }],
        search: {
          names: { query: '', options: plainSearch },
          contents: {
            query: '(a+)+b',
            options: { ...plainSearch, regex: true },
          },
          kind: 'files',
          subfolders: true,
          includeHidden: true,
          includeOnline: false,
        },
        codePage: 'utf-8',
      },
      () => entries,
      () => 'slow',
      1000,
    );
    assert.strictEqual(slowContent.slow, true);
    assert.deepStrictEqual(slowContent.rest, []);
  });

  test('handles directories with over 150,000 matching files or subdirectories without call-stack overflow', async () => {
    const root = path.resolve('/huge');
    const manyFiles = Array.from({ length: 150_000 }, (_, at) =>
      file(`f${at}.txt`),
    );
    const filesResult = await walkSearch(
      {
        root,
        pending: [{ under: '', hidden: false }],
        search: {
          names: { query: '', options: plainSearch },
          kind: 'files',
          subfolders: false,
          includeHidden: true,
          includeOnline: false,
        },
        codePage: 'utf-8',
      },
      () => manyFiles,
      () => 'none',
      1000,
    );
    assert.strictEqual(filesResult.matched, 150_000);

    const manyDirs = Array.from({ length: 150_000 }, (_, at) => dir(`d${at}`));
    let clock = 0;
    const dirsResult = await walkSearch(
      {
        root,
        pending: [{ under: '', hidden: false }],
        search: {
          names: { query: '', options: plainSearch },
          kind: 'files',
          subfolders: true,
          includeHidden: true,
          includeOnline: false,
        },
        codePage: 'utf-8',
      },
      () => {
        clock += 100;
        return manyDirs;
      },
      () => 'none',
      50,
      undefined,
      () => clock,
    );
    assert.strictEqual(dirsResult.rest.length, 150_000);
    assert.strictEqual(dirsResult.rest[0]?.under, `d0${path.sep}`);
  });
});
