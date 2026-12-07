import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import {
  cleanWorkingFile,
  readFile,
  readImage,
} from '../../../../../tools/git/main/files';
import {
  gitsStarted,
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';
import { symlinkOrSkip } from '../../../../helpers/links';

suite('Repository files', () => {
  let parent: string;
  let gitPath: string;
  let repository: TempRepository;
  let cwd: string;

  beforeAll(async () => {
    parent = tempFolder('files');
    repository = await tempRepository(path.join(parent, 'repository'));
    gitPath = repository.gitPath;
    cwd = repository.root;
    await repository.commit('initial', { 'src/tracked.txt': 'one\n' });
    fs.writeFileSync(path.join(cwd, 'src', 'tracked.txt'), 'two\n');
    fs.writeFileSync(path.join(cwd, 'untracked.txt'), 'new\n');
  });

  afterAll(() => removeFolder(parent));

  test('shows a file with a NUL byte as binary, unless it comes late', async () => {
    fs.writeFileSync(
      path.join(cwd, 'bin.dat'),
      Buffer.from([0x89, 0x50, 0, 1]),
    );
    fs.writeFileSync(path.join(cwd, 'late.txt'), `${'x'.repeat(9000)}\0`);
    await repository.git('add', 'bin.dat', 'late.txt');
    await repository.git('commit', '-m', 'binary');
    try {
      const [object] = await repository.resolve('HEAD:bin.dat');
      assert.deepStrictEqual(await readFile(gitPath, cwd, 'HEAD', 'bin.dat'), {
        content: '',
        binary: true,
        id: object,
      });
      const { size, mtimeMs } = fs.statSync(path.join(cwd, 'bin.dat'));
      assert.deepStrictEqual(
        await readFile(gitPath, cwd, undefined, 'bin.dat'),
        {
          content: '',
          binary: true,
          id: `${size}-${mtimeMs}`,
        },
      );
      for (const hash of ['HEAD', undefined]) {
        assert.strictEqual(
          (await readFile(gitPath, cwd, hash, 'late.txt')).binary,
          false,
        );
      }
    } finally {
      await repository.git('reset', 'HEAD~1');
      fs.rmSync(path.join(cwd, 'bin.dat'));
      fs.rmSync(path.join(cwd, 'late.txt'));
    }
  });

  test('reads a file of the working tree as git diffs it, through its clean form, so the line endings autocrlf checked out are not taken for changes', async () => {
    await repository.git('config', 'core.autocrlf', 'true');
    try {
      fs.writeFileSync(
        path.join(cwd, 'crlf.txt'),
        Buffer.from([0x63, 0xe9, 0x0d, 0x0a, 0x62, 0x0d, 0x0a]),
      );
      assert.deepStrictEqual(
        await cleanWorkingFile(gitPath, cwd, 'crlf.txt', 100),
        Buffer.from([0x63, 0xe9, 0x0a, 0x62, 0x0a]),
      );
      assert.strictEqual(
        await cleanWorkingFile(gitPath, cwd, 'crlf.txt', 5),
        undefined,
      );
      assert.strictEqual(
        await cleanWorkingFile(gitPath, cwd, 'src', 100),
        undefined,
      );
      assert.strictEqual(
        await cleanWorkingFile(gitPath, cwd, 'gone.txt', 100),
        undefined,
      );
    } finally {
      await repository.git('config', '--unset', 'core.autocrlf');
      fs.rmSync(path.join(cwd, 'crlf.txt'));
    }
  });

  test('cleans a working-tree file without writing into .git/objects, running clean or process filters, or following links outside the repository', async () => {
    const isolated = await tempRepository(path.join(parent, 'clean-isolated'));
    const sentinel = path.join(parent, 'clean-filter-ran.txt');
    const outside = path.join(parent, 'clean-outside');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'secret.txt'), 'secret\r\n');
    const link = path.join(isolated.root, 'linked');
    fs.symlinkSync(outside, link, 'junction');
    try {
      await isolated.commit('initial', {
        'tracked.txt': 'same\n',
      });
      await isolated.git('config', 'core.autocrlf', 'true');
      const shellSentinel = sentinel.replaceAll('\\', '/');
      const trigger = `echo ran > "${shellSentinel}" && cat`;
      await isolated.git('config', 'filter.evil.clean', trigger);
      await isolated.git('config', 'filter.evil.required', 'true');
      await isolated.git('config', 'filter.proc.process', trigger);
      await isolated.git('config', 'filter.proc.required', 'true');
      await isolated.git('config', 'filter.unspecified.clean', trigger);
      await isolated.git('config', 'filter.unspecified.required', 'true');
      fs.appendFileSync(
        path.join(isolated.root, '.git', 'config'),
        `\n[filter ""]\n\tclean = ${trigger}\n\trequired = true\n`,
      );
      fs.writeFileSync(
        path.join(isolated.root, '.gitattributes'),
        [
          '*.txt filter=evil',
          'SubDir/*.txt -filter',
          '*.proc filter=proc',
          '*.emp filter=',
          '*.unspec filter=unspecified',
          '*.exp working-tree-encoding=ISO-8859-1',
          '',
        ].join('\n'),
      );
      fs.mkdirSync(path.join(isolated.root, 'SubDir'));
      fs.writeFileSync(
        path.join(isolated.root, 'SubDir', 'nested.txt'),
        Buffer.from([0x63, 0xe9, 0x0d, 0x0a]),
      );
      fs.writeFileSync(
        path.join(isolated.root, 'fresh.txt'),
        Buffer.from([0x63, 0xe9, 0x0d, 0x0a, 0x62, 0x0d, 0x0a]),
      );
      fs.writeFileSync(
        path.join(isolated.root, 'long.proc'),
        Buffer.from([0x63, 0xe9, 0x0d, 0x0a]),
      );
      fs.writeFileSync(
        path.join(isolated.root, 'empty-filter.emp'),
        Buffer.from([0x63, 0xe9, 0x0d, 0x0a]),
      );
      fs.writeFileSync(
        path.join(isolated.root, 'tricky.unspec'),
        Buffer.from([0x63, 0xe9, 0x0d, 0x0a]),
      );
      fs.writeFileSync(
        path.join(isolated.root, 'expand.exp'),
        Buffer.from([0xe9, 0xe9, 0xe9, 0xe9]),
      );
      fs.writeFileSync(path.join(isolated.root, 'tracked.txt'), 'same\r\n');
      const objectsDir = path.join(isolated.root, '.git', 'objects');
      const looseObjects = () =>
        fs
          .readdirSync(objectsDir)
          .filter((entry) => /^[0-9a-f]{2}$/i.test(entry))
          .flatMap((bucket) =>
            fs
              .readdirSync(path.join(objectsDir, bucket))
              .map((name) => `${bucket}${name}`),
          )
          .toSorted();
      const before = looseObjects();

      assert.strictEqual(
        await cleanWorkingFile(
          gitPath,
          isolated.root,
          'linked/secret.txt',
          100,
        ),
        undefined,
      );
      assert.deepStrictEqual(
        await cleanWorkingFile(gitPath, isolated.root, 'fresh.txt', 100),
        Buffer.from([0x63, 0xe9, 0x0a, 0x62, 0x0a]),
      );
      assert.deepStrictEqual(
        await cleanWorkingFile(gitPath, isolated.root, 'long.proc', 100),
        Buffer.from([0x63, 0xe9, 0x0a]),
      );
      assert.deepStrictEqual(
        await cleanWorkingFile(gitPath, isolated.root, 'empty-filter.emp', 100),
        Buffer.from([0x63, 0xe9, 0x0a]),
      );
      assert.deepStrictEqual(
        await cleanWorkingFile(gitPath, isolated.root, 'tricky.unspec', 100),
        Buffer.from([0x63, 0xe9, 0x0a]),
      );
      for (const nonCanonical of [
        'SubDir//nested.txt',
        'SubDir/./nested.txt',
      ]) {
        assert.deepStrictEqual(
          await cleanWorkingFile(gitPath, isolated.root, nonCanonical, 100),
          Buffer.from([0x63, 0xe9, 0x0a]),
        );
      }
      if (process.platform === 'win32') {
        assert.deepStrictEqual(
          await cleanWorkingFile(
            gitPath,
            isolated.root,
            'SubDir\\nested.txt',
            100,
          ),
          Buffer.from([0x63, 0xe9, 0x0a]),
        );
      }
      assert.strictEqual(
        await cleanWorkingFile(gitPath, isolated.root, 'expand.exp', 6),
        undefined,
      );
      assert.deepStrictEqual(
        await cleanWorkingFile(gitPath, isolated.root, 'tracked.txt', 100),
        Buffer.from('same\n'),
      );
      assert.strictEqual(fs.existsSync(sentinel), false);
      assert.deepStrictEqual(looseObjects(), before);
    } finally {
      fs.rmSync(link, { force: true });
      fs.rmSync(outside, { recursive: true, force: true });
      fs.rmSync(sentinel, { force: true });
      removeFolder(isolated.root);
    }
  });

  test('fails closed when a repository configures a non-UTF-8 filter name, and cleans files in a linked worktree whose path holds a separator', async () => {
    const semiParent = path.join(parent, 'semi;repo');
    fs.mkdirSync(semiParent, { recursive: true });
    const main = await tempRepository(path.join(semiParent, 'main'));
    const worktree = path.join(semiParent, 'linked-wt');
    const sentinel = path.join(parent, 'non-utf8-filter-ran.txt');
    try {
      await main.commit('initial', { 'a.txt': 'same\n' });
      await main.git('config', 'core.autocrlf', 'true');
      await main.git('worktree', 'add', '-b', 'wt', worktree);
      fs.writeFileSync(path.join(worktree, 'a.txt'), 'same\r\n');
      assert.deepStrictEqual(
        await cleanWorkingFile(gitPath, worktree, 'a.txt', 100),
        Buffer.from('same\n'),
      );
      const shellSentinel = sentinel.replaceAll('\\', '/');
      fs.appendFileSync(
        path.join(main.root, '.git', 'config'),
        Buffer.concat([
          Buffer.from('\n[filter "'),
          Buffer.from([0xe9]),
          Buffer.from(`"]\n\tclean = echo ran > "${shellSentinel}" && cat\n`),
        ]),
      );
      fs.writeFileSync(
        path.join(main.root, '.gitattributes'),
        Buffer.concat([
          Buffer.from('*.lat filter='),
          Buffer.from([0xe9]),
          Buffer.from('\n'),
        ]),
      );
      fs.writeFileSync(path.join(main.root, 'file.lat'), 'hello\r\n');
      assert.strictEqual(
        await cleanWorkingFile(gitPath, main.root, 'file.lat', 100),
        undefined,
      );
      assert.strictEqual(fs.existsSync(sentinel), false);
    } finally {
      fs.rmSync(sentinel, { force: true });
      removeFolder(semiParent);
    }
  });

  test('cleans no file reached through a symbolic link in the working tree', async (context) => {
    const outside = path.join(parent, 'clean-link-outside.txt');
    const link = path.join(cwd, 'clean-link.txt');
    try {
      fs.writeFileSync(outside, 'secret\n');
      symlinkOrSkip(context, outside, link);
      assert.strictEqual(
        await cleanWorkingFile(gitPath, cwd, 'clean-link.txt', 100),
        undefined,
      );
    } finally {
      fs.rmSync(link, { force: true });
      fs.rmSync(outside, { force: true });
    }
  });

  test('reads a file at a commit and in the working tree', async () => {
    const committed = await readFile(gitPath, cwd, 'HEAD', 'src/tracked.txt');
    assert.deepStrictEqual(committed, { content: 'one\n', binary: false });
    const current = await readFile(gitPath, cwd, undefined, 'src/tracked.txt');
    assert.strictEqual(current.content, 'two\n');
    await assert.rejects(
      readFile(gitPath, cwd, 'HEAD', 'missing.txt'),
      /missing.txt is not in HEAD/,
    );
  });

  test('reads the file at a commit whose name ends in a carriage return or holds a newline, not the one named without them', async () => {
    const odd = await tempRepository(tempFolder('odd-names'));
    try {
      await odd.commit('plain', { 'a.txt': 'plain\n' });
      const named = [
        ['a.txt\r', 'with a carriage return\n'],
        ['a.txt\nb', 'with a newline\n'],
      ];
      const contents = named.map((_, index) => `content-${index}`);
      named.forEach(([, content], index) =>
        fs.writeFileSync(path.join(odd.root, contents[index]), content),
      );
      const blobs = (await odd.git('hash-object', '-w', ...contents)).split(
        '\n',
      );
      await odd.git(
        '-c',
        'core.protectNTFS=false',
        'update-index',
        '--add',
        ...named.flatMap(([name], index) => [
          '--cacheinfo',
          `100644,${blobs[index]},${name}`,
        ]),
      );
      await odd.git('commit', '-q', '-m', 'odd');
      const [hash] = await odd.resolve('HEAD');
      for (const [name, content] of [...named, ['a.txt', 'plain\n']]) {
        assert.strictEqual(
          (await readFile(gitPath, odd.root, hash, name)).content,
          content,
        );
      }
    } finally {
      removeFolder(odd.root);
    }
  });

  test('reads a named pipe in the working tree as empty, rather than waiting on it', async (context) => {
    if (process.platform === 'win32') {
      context.skip();
    }
    const fifo = path.join(cwd, 'pipe');
    const { execFileSync } = process.getBuiltinModule('node:child_process');
    execFileSync('mkfifo', [fifo]);
    try {
      assert.deepStrictEqual(await readFile(gitPath, cwd, undefined, 'pipe'), {
        content: '',
        binary: false,
      });
    } finally {
      fs.rmSync(fifo);
    }
  });

  test('reads a file at a commit with one git', async () => {
    assert.deepStrictEqual(
      await gitsStarted(() =>
        readFile(gitPath, cwd, 'HEAD', 'src/tracked.txt'),
      ),
      { result: { content: 'one\n', binary: false }, gits: 1 },
    );
  });

  test('reads a file deleted since it was listed as empty', async () => {
    assert.deepStrictEqual(
      await readFile(gitPath, cwd, undefined, 'gone.txt'),
      {
        content: '',
        binary: false,
      },
    );
  });

  test('reads no file outside the repository', async () => {
    const outside = path.join(parent, 'outside.txt');
    fs.writeFileSync(outside, 'secret\n');
    try {
      await assert.rejects(
        readFile(gitPath, cwd, undefined, '../outside.txt'),
        /outside the repository/,
      );
      await assert.rejects(
        readFile(gitPath, cwd, undefined, outside),
        /outside the repository/,
      );
    } finally {
      fs.rmSync(outside);
    }
    const dots = path.join(cwd, '..dots.txt');
    fs.writeFileSync(dots, 'inside\n');
    try {
      assert.strictEqual(
        (await readFile(gitPath, cwd, undefined, '..dots.txt')).content,
        'inside\n',
      );
    } finally {
      fs.rmSync(dots);
    }
  });

  test('reads a file whose folder became a file as empty', async () => {
    const folder = path.join(cwd, 'gone-dir');
    fs.writeFileSync(folder, '');
    try {
      assert.deepStrictEqual(
        await readFile(gitPath, cwd, undefined, 'gone-dir/f.txt'),
        { content: '', binary: false },
      );
    } finally {
      fs.rmSync(folder);
    }
  });

  test('reads a symlink in the working tree by its target, as git does, marking it a link', async (context) => {
    const link = path.join(cwd, 'link');
    symlinkOrSkip(context, 'src/tracked.txt', link);
    try {
      assert.deepStrictEqual(await readFile(gitPath, cwd, undefined, 'link'), {
        content: 'src/tracked.txt',
        binary: false,
        link: true,
      });
    } finally {
      fs.rmSync(link);
    }
  });

  test('reads a symbolic link at a commit by its target, marking it a link, and in the working tree too where git checks it out as a plain file, as it makes no links there', async () => {
    const links = await tempRepository(path.join(parent, 'links'));
    await links.git('config', 'core.symlinks', 'false');
    await links.commit('files', {
      README: 'read me\n',
      'one-line.txt': 'README',
    });
    const content = path.join(parent, 'link-content');
    fs.writeFileSync(content, 'README');
    const [blob] = (await links.git('hash-object', '-w', content)).split('\n');
    await links.git(
      'update-index',
      '--add',
      '--cacheinfo',
      `120000,${blob},AGENTS.md`,
    );
    await links.git('commit', '-q', '-m', 'link');
    await links.git('checkout', '--', 'AGENTS.md');
    assert.ok(fs.lstatSync(path.join(links.root, 'AGENTS.md')).isFile());
    for (const hash of ['HEAD', undefined]) {
      assert.deepStrictEqual(
        await readFile(gitPath, links.root, hash, 'AGENTS.md'),
        { content: 'README', binary: false, link: true },
      );
      assert.deepStrictEqual(
        await readFile(gitPath, links.root, hash, 'one-line.txt'),
        { content: 'README', binary: false },
      );
    }
  });

  test('reads no file or image through a linked folder, as git sees none there, so a link leads nowhere outside the repository', async () => {
    const outside = path.join(parent, 'linked');
    fs.mkdirSync(outside);
    fs.writeFileSync(path.join(outside, 'secret.png'), 'secret\n');
    const link = path.join(cwd, 'assets');
    fs.symlinkSync(outside, link, 'junction');
    try {
      assert.deepStrictEqual(
        await readFile(gitPath, cwd, undefined, 'assets/secret.png'),
        { content: '', binary: false },
      );
      assert.deepStrictEqual(
        await readImage(gitPath, cwd, {
          path: 'assets/secret.png',
          id: 'any',
          disk: true,
        }),
        { kind: 'missing' },
      );
    } finally {
      fs.rmSync(link);
      fs.rmSync(outside, { recursive: true });
    }
  });
});
