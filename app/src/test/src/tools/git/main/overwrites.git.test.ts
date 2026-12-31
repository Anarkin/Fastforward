import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterEach, beforeEach, suite, test } from 'vitest';
import { plainOf } from '../../../../../lib/shared/sentences';
import {
  mergeUpstream,
  rebaseUpstream,
} from '../../../../../tools/git/main/branches';
import {
  cherryPickCommit,
  mergeTarget,
  rebaseOnto,
  resetToCommit,
  revertCommit,
} from '../../../../../tools/git/main/historyOps';
import { pushStash } from '../../../../../tools/git/main/stashOps';
import { strings } from '../../../../../lib/shared/strings';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const gitPath = 'git';

suite('What an operation of git writes', () => {
  let folder: string;
  let repository: TempRepository;

  beforeEach(async () => {
    folder = tempFolder('overwrites');
    repository = await tempRepository(path.join(folder, 'repo'));
    await repository.git('config', 'user.name', 'Test User');
    await repository.git('config', 'user.email', 'test@example.com');
    await repository.git('config', 'core.autocrlf', 'false');
    await repository.commit('base', { shared: 'base\n' });
  });

  afterEach(() => removeFolder(folder));

  const at = (name: string) => path.join(repository.root, name);
  const read = (name: string) => fs.readFileSync(at(name), 'utf8');
  const subject = async () =>
    (await repository.git('log', '-1', '--format=%s')).trim();

  async function diverged(): Promise<string> {
    await repository.git('checkout', '-b', 'side');
    await repository.commit('tracks the secrets', {
      '.env': 'theirs\n',
      'other.txt': 'other\n',
    });
    const [side] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await repository.commit('goes on', { mine: 'mine\n' });
    fs.writeFileSync(
      path.join(repository.root, '.git', 'info', 'exclude'),
      '.env\n',
    );
    return side;
  }

  test('is never over a file ignored here: no merge, rebase, cherry-pick or pull of a branch that tracks it goes on, as git says nothing of it unless it fast-forwards', async () => {
    const side = await diverged();
    const [head] = await repository.resolve('HEAD');
    fs.writeFileSync(at('.env'), 'my secrets\n');
    const { root } = repository;
    const branch = 'refs/heads/side';
    for (const [name, run] of Object.entries({
      merge: () => mergeTarget(gitPath, root, branch, 'default'),
      'merge without a fast-forward': () =>
        mergeTarget(gitPath, root, branch, 'no-ff'),
      squash: () => mergeTarget(gitPath, root, branch, 'squash'),
      rebase: () => rebaseOnto(gitPath, root, branch, 'default'),
      'cherry-pick': () => cherryPickCommit(gitPath, root, side),
      'pull by merging': () => mergeUpstream(gitPath, root, branch),
      'pull by rebasing': () => rebaseUpstream(gitPath, root, branch, false),
    })) {
      await assert.rejects(
        run(),
        { message: plainOf(strings.overwrites.ignored(['.env'])) },
        name,
      );
      assert.strictEqual(read('.env'), 'my secrets\n', name);
      assert.deepStrictEqual(await repository.resolve('HEAD'), [head], name);
    }
    fs.writeFileSync(at('.env'), 'theirs\n');
    assert.strictEqual(
      await mergeTarget(gitPath, root, branch, 'default'),
      'merged',
    );
    assert.strictEqual(read('.env'), 'theirs\n');
  });

  test('lets a merge go on that leaves the ignored file alone, as of a branch made before the file was dropped from the repository and ignored', async () => {
    await repository.commit('tracks', { '.env': 'old\n' });
    await repository.git('checkout', '-b', 'side');
    await repository.commit('works on', { work: 'work\n' });
    await repository.git('checkout', 'main');
    await repository.git('rm', '--cached', '--quiet', '.env');
    fs.writeFileSync(at('.gitignore'), '.env\n');
    await repository.git('add', '.gitignore');
    await repository.git('commit', '-m', 'ignores');
    fs.writeFileSync(at('.env'), 'my secrets\n');
    assert.strictEqual(
      await mergeTarget(gitPath, repository.root, 'refs/heads/side', 'default'),
      'merged',
    );
    assert.strictEqual(read('.env'), 'my secrets\n');
    const [dropped] = await repository.resolve('HEAD^1');
    await assert.rejects(revertCommit(gitPath, repository.root, dropped), {
      message: plainOf(strings.overwrites.ignored(['.env'])),
    });
    assert.strictEqual(read('.env'), 'my secrets\n');
  });

  test('is never over a file not tracked here as it resets hard to a commit that has it, as its question says they are kept, unless it is the same', async () => {
    await repository.commit('tracks', { 'config.json': 'old\n' });
    const [tracked] = await repository.resolve('HEAD');
    await repository.git('rm', '--cached', '--quiet', 'config.json');
    await repository.git('commit', '-m', 'drops');
    fs.writeFileSync(at('config.json'), 'mine\n');
    fs.writeFileSync(at('untouched.txt'), 'kept\n');
    const { root } = repository;
    await assert.rejects(resetToCommit(gitPath, root, tracked, 'hard'), {
      message: plainOf(strings.overwrites.untracked(['config.json'])),
    });
    assert.strictEqual(read('config.json'), 'mine\n');
    await resetToCommit(gitPath, root, tracked, 'mixed');
    await resetToCommit(gitPath, root, 'HEAD', 'hard');
    assert.strictEqual(read('config.json'), 'old\n');
    await repository.git('rm', '--cached', '--quiet', 'config.json');
    await resetToCommit(gitPath, root, tracked, 'hard');
    assert.strictEqual(read('untouched.txt'), 'kept\n');
  });

  test('names the files in the way, the first few of many', () => {
    const names = ['a', 'b', 'c', 'd', 'e', 'f'];
    assert.match(
      plainOf(strings.overwrites.ignored(names)),
      /: "a", "b", "c", "d", "e", …$/,
    );
    assert.match(
      plainOf(strings.overwrites.untracked(['a', 'b'])),
      /: "a", "b"$/,
    );
  });

  test('merges under the short name of a branch or a tag, as git writes it itself, but the whole one where the short is another', async () => {
    await repository.git('checkout', '-b', 'feature/login');
    await repository.commit('login', { login: 'login\n' });
    await repository.git('tag', 'v1');
    await repository.git('checkout', 'main');
    await repository.commit('goes on', { mine: 'mine\n' });
    const { root } = repository;
    const merge = (ref: string) => mergeTarget(gitPath, root, ref, 'no-ff');
    await merge('refs/heads/feature/login');
    assert.match(await subject(), /^Merge branch 'feature\/login'/);
    await repository.git('reset', '--hard', 'HEAD^1');
    await merge('refs/tags/v1');
    assert.match(await subject(), /^Merge tag 'v1'/);
    await repository.git('reset', '--hard', 'HEAD^1');
    await repository.git('tag', 'feature/login', 'HEAD');
    await merge('refs/heads/feature/login');
    assert.strictEqual(read('login'), 'login\n');
  });

  test('is never over a local file standing where it needs a folder, ignored for a merge, a cherry-pick or a rebase and not tracked for a hard reset', async () => {
    await repository.git('checkout', '-b', 'side');
    await repository.commit('folders', {
      'build/x.txt': 'x\n',
      'notes/y.txt': 'y\n',
    });
    const [side] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await repository.commit('goes on', { mine: 'mine\n' });
    fs.writeFileSync(
      path.join(repository.root, '.git', 'info', 'exclude'),
      'build\n',
    );
    fs.writeFileSync(at('build'), 'my build\n');
    const { root } = repository;
    for (const run of [
      () => mergeTarget(gitPath, root, side, 'default'),
      () => cherryPickCommit(gitPath, root, side),
      () => rebaseOnto(gitPath, root, side, 'default'),
    ]) {
      await assert.rejects(run(), {
        message: plainOf(strings.overwrites.ignored(['build'])),
      });
    }
    fs.rmSync(at('build'));
    fs.writeFileSync(at('notes'), 'my notes\n');
    await assert.rejects(resetToCommit(gitPath, root, side, 'hard'), {
      message: plainOf(strings.overwrites.untracked(['notes'])),
    });
    assert.strictEqual(read('notes'), 'my notes\n');
  });

  test('goes on over the folder a submodule left behind, which git writes nothing in', async () => {
    const inner = await tempRepository(path.join(folder, 'inner'));
    await inner.commit('inner', { 'inner.txt': 'inner\n' });
    const [before] = await repository.resolve('HEAD');
    await repository.git(
      '-c',
      'protocol.file.allow=always',
      'submodule',
      'add',
      '--quiet',
      inner.root,
      'sub',
    );
    await repository.git('commit', '-m', 'adds sub');
    const [after] = await repository.resolve('HEAD');
    const { root } = repository;
    await resetToCommit(gitPath, root, before, 'hard');
    assert.ok(fs.existsSync(at('sub')));
    await resetToCommit(gitPath, root, after, 'hard');
    assert.deepStrictEqual(await repository.resolve('HEAD'), [after]);
  });

  test('goes on with more long paths than fit the command line of Windows, and compares many files left here at once, as it started git for each', async () => {
    const deep = at(path.join('a'.repeat(80), 'b'.repeat(80)));
    const [before] = await repository.resolve('HEAD');
    await repository.git('config', 'core.longpaths', 'true');
    fs.mkdirSync(deep, { recursive: true });
    for (let each = 0; each < 250; each++) {
      fs.writeFileSync(path.join(deep, `${each}.txt`), `${each}\n`);
    }
    await repository.git('add', '-A');
    await repository.git('commit', '--quiet', '-m', 'many');
    const [after] = await repository.resolve('HEAD');
    const { root } = repository;
    await resetToCommit(gitPath, root, before, 'mixed');
    await resetToCommit(gitPath, root, after, 'hard');
    await resetToCommit(gitPath, root, before, 'hard');
    await repository.commit('goes on', { mine: 'mine\n' });
    assert.strictEqual(
      await mergeTarget(gitPath, root, after, 'default'),
      'merged',
    );
  });

  test('rebases onto a commit behind it as git does, changing nothing, whatever is ignored here that the commit tracks', async () => {
    await repository.commit('tracks', { 'config.json': 'old\n' });
    const [tracked] = await repository.resolve('HEAD');
    await repository.git('rm', '--cached', '--quiet', 'config.json');
    fs.writeFileSync(at('.gitignore'), 'config.json\n');
    await repository.git('add', '.gitignore');
    await repository.git('commit', '-m', 'ignores');
    fs.writeFileSync(at('config.json'), 'mine\n');
    assert.strictEqual(
      await rebaseOnto(gitPath, repository.root, tracked, 'default'),
      'upToDate',
    );
    assert.strictEqual(read('config.json'), 'mine\n');
  });

  test('rebases over no ignored file that a commit it replays once had or dropped, as replaying it wrote over the file and then deleted it', async () => {
    const exclude = path.join(repository.root, '.git', 'info', 'exclude');
    fs.writeFileSync(exclude, '.env\nold.json\n');
    fs.writeFileSync(at('old.json'), 'old\n');
    await repository.git('add', '--force', 'old.json');
    await repository.git('commit', '-m', 'tracks');
    await repository.git('branch', 'upstream');
    fs.writeFileSync(at('.env'), 'by accident\n');
    await repository.git('add', '--force', '.env');
    await repository.git('commit', '-m', 'adds secrets');
    await repository.git('rm', '--cached', '--quiet', '.env');
    await repository.git('commit', '-m', 'drops secrets');
    await repository.git('checkout', 'upstream');
    await repository.commit('moves on', { theirs: 'theirs\n' });
    await repository.git('checkout', 'main');
    fs.writeFileSync(at('.env'), 'mine, edited since\n');
    const { root } = repository;
    const branch = 'refs/heads/upstream';
    for (const rebase of [
      () => rebaseOnto(gitPath, root, branch, 'default'),
      () => rebaseUpstream(gitPath, root, branch, false),
    ]) {
      await assert.rejects(rebase(), {
        message: plainOf(strings.overwrites.ignored(['.env'])),
      });
      assert.strictEqual(read('.env'), 'mine, edited since\n');
    }
    fs.rmSync(at('.env'));
    await repository.git('rm', '--cached', '--quiet', 'old.json');
    await repository.git('commit', '-m', 'drops it here');
    await assert.rejects(rebaseOnto(gitPath, root, branch, 'default'), {
      message: plainOf(strings.overwrites.ignored(['old.json'])),
    });
    assert.strictEqual(read('old.json'), 'old\n');
    fs.rmSync(at('old.json'));
    assert.strictEqual(
      await rebaseOnto(gitPath, root, branch, 'default'),
      'rebased',
    );
  });

  test('is never over a file whose name differs only in case, where the disk tells the two not apart', async () => {
    await repository.git('checkout', '-b', 'side');
    await repository.commit('tracks', { 'Config.json': 'theirs\n' });
    const [side] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    await repository.commit('goes on', { mine: 'mine\n' });
    fs.writeFileSync(at('config.json'), 'mine\n');
    const foldsCase = fs.existsSync(at('CONFIG.JSON'));
    const { root } = repository;
    const reset = resetToCommit(gitPath, root, side, 'hard');
    if (!foldsCase) {
      await reset;
      assert.strictEqual(read('config.json'), 'mine\n');
      return;
    }
    await assert.rejects(reset, {
      message: plainOf(strings.overwrites.untracked(['config.json'])),
    });
    fs.writeFileSync(
      path.join(repository.root, '.git', 'info', 'exclude'),
      'config.json\n',
    );
    await assert.rejects(mergeTarget(gitPath, root, side, 'default'), {
      message: plainOf(strings.overwrites.ignored(['config.json'])),
    });
    assert.strictEqual(read('config.json'), 'mine\n');
  });

  test('is never over a file standing where a submodule goes', async () => {
    const inner = await tempRepository(path.join(folder, 'inner'));
    await inner.commit('inner', { 'inner.txt': 'inner\n' });
    await repository.git('checkout', '-b', 'side');
    await repository.git(
      '-c',
      'protocol.file.allow=always',
      'submodule',
      'add',
      '--quiet',
      inner.root,
      'sub',
    );
    await repository.git('commit', '-m', 'adds sub');
    const [side] = await repository.resolve('HEAD');
    await repository.git('checkout', 'main');
    fs.rmSync(at('sub'), { recursive: true, force: true });
    fs.writeFileSync(at('sub'), 'my file\n');
    const { root } = repository;
    await assert.rejects(resetToCommit(gitPath, root, side, 'hard'), {
      message: plainOf(strings.overwrites.untracked(['sub'])),
    });
    assert.strictEqual(read('sub'), 'my file\n');
  });

  test('rebases over an ignored file both sides dropped from the repository, which git leaves alone', async () => {
    fs.writeFileSync(at('.env'), 'old\n');
    await repository.git('add', '--force', '.env');
    await repository.git('commit', '-m', 'tracks');
    for (const branch of ['upstream', 'side']) {
      await repository.git('checkout', '-b', branch, 'main');
      await repository.git('rm', '--cached', '--quiet', '.env');
      fs.writeFileSync(at('.gitignore'), '.env\n');
      await repository.git('add', '.gitignore');
      await repository.git('commit', '-m', 'drops and ignores');
      await repository.commit(`goes on ${branch}`, { [branch]: 'more\n' });
      fs.rmSync(at('.env'), { force: true });
    }
    fs.writeFileSync(at('.env'), 'mine\n');
    assert.strictEqual(
      await rebaseOnto(
        gitPath,
        repository.root,
        'refs/heads/upstream',
        'default',
      ),
      'rebased',
    );
    assert.strictEqual(read('.env'), 'mine\n');
  });

  test('refuses hard reset when an unstaged directory with untracked files, a nested git repo, or an untracked file replacing a tracked directory obstructs HEAD', async () => {
    await repository.commit('tracks files and dir', {
      foo: 'tracked file\n',
      nested: 'tracked file 2\n',
      'dir/a.txt': 'in dir\n',
    });
    const { root } = repository;

    fs.rmSync(at('foo'));
    fs.mkdirSync(at('foo'));
    fs.writeFileSync(at(path.join('foo', 'secret.txt')), 'untracked inside\n');
    await assert.rejects(resetToCommit(gitPath, root, 'HEAD', 'hard'), {
      message: plainOf(strings.overwrites.untracked(['foo/secret.txt'])),
    });
    assert.strictEqual(read('foo/secret.txt'), 'untracked inside\n');
    fs.rmSync(at('foo'), { recursive: true, force: true });
    await repository.git('checkout', '--', 'foo');

    fs.rmSync(at('nested'));
    const inner = await tempRepository(at('nested'));
    await inner.commit('inner commit', { 'keep.txt': 'committed inside\n' });
    await assert.rejects(resetToCommit(gitPath, root, 'HEAD', 'hard'), {
      message: plainOf(strings.overwrites.untracked(['nested/'])),
    });
    await assert.rejects(
      pushStash(gitPath, root, {
        mode: 'all',
        message: '',
        includeUntracked: true,
        keepIndex: false,
      }),
      {
        message: plainOf(strings.overwrites.untracked(['nested/'])),
      },
    );
    fs.writeFileSync(
      path.join(repository.root, '.git', 'info', 'exclude'),
      'nested/\n',
    );
    await assert.rejects(
      pushStash(gitPath, root, {
        mode: 'all',
        message: '',
        includeUntracked: true,
        keepIndex: false,
      }),
      {
        message: plainOf(strings.overwrites.ignored(['nested/'])),
      },
    );
    fs.writeFileSync(path.join(repository.root, '.git', 'info', 'exclude'), '');
    assert.strictEqual(read('nested/keep.txt'), 'committed inside\n');
    fs.rmSync(at('nested'), { recursive: true, force: true });
    fs.mkdirSync(at(path.join('nested', 'sub')), { recursive: true });
    const deeper = await tempRepository(at(path.join('nested', 'sub')));
    await deeper.commit('deep commit', { 'deep.txt': 'deep inside\n' });
    await assert.rejects(resetToCommit(gitPath, root, 'HEAD', 'hard'), {
      message: plainOf(strings.overwrites.untracked(['nested/sub/'])),
    });
    await assert.rejects(
      pushStash(gitPath, root, {
        mode: 'all',
        message: '',
        includeUntracked: true,
        keepIndex: false,
      }),
      {
        message: plainOf(strings.overwrites.untracked(['nested/sub/'])),
      },
    );
    assert.strictEqual(read('nested/sub/deep.txt'), 'deep inside\n');
    fs.rmSync(at('nested'), { recursive: true, force: true });
    await repository.git('checkout', '--', 'nested');

    fs.rmSync(at('dir'), { recursive: true, force: true });
    fs.writeFileSync(at('dir'), 'my untracked file\n');
    await assert.rejects(resetToCommit(gitPath, root, 'HEAD', 'hard'), {
      message: plainOf(strings.overwrites.untracked(['dir'])),
    });
    assert.strictEqual(read('dir'), 'my untracked file\n');
  });
});
