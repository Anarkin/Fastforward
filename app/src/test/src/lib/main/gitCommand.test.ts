import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  gitEnv,
  gitGuards,
  inheritedEnv,
  realGit,
  withEnvOverrides,
} from '../../../../lib/main/gitCommand';
import { withEnv } from '../../../helpers/env';

suite('Running git', () => {
  test('runs git without prompting for credentials or lazy-fetching promisor objects', () => {
    assert.strictEqual(gitEnv().GIT_TERMINAL_PROMPT, '0');
    assert.strictEqual(gitEnv().GIT_NO_LAZY_FETCH, '1');
  });

  test('lets git fill its output buffer instead of flushing it after every commit', () => {
    assert.strictEqual(gitEnv().GIT_FLUSH, '0');
  });

  test('takes paths literally unless asked for pathspec magic', () => {
    assert.strictEqual(gitEnv().GIT_LITERAL_PATHSPECS, '1');
    assert.strictEqual(gitEnv(true).GIT_LITERAL_PATHSPECS, '0');
  });

  test('leaves out the pathspec settings and the repository the environment names, as git refuses them with literal paths and the app reads the repository it opened', async () => {
    const inherited = {
      GIT_GLOB_PATHSPECS: '1',
      GIT_NOGLOB_PATHSPECS: '1',
      GIT_ICASE_PATHSPECS: '1',
      GIT_DIR: 'elsewhere',
      GIT_WORK_TREE: 'elsewhere',
      GIT_INDEX_FILE: 'elsewhere',
      GIT_OBJECT_DIRECTORY: 'elsewhere',
      GIT_COMMON_DIR: 'elsewhere',
    };
    await withEnv(inherited, () => {
      for (const env of [gitEnv(), gitEnv(true)]) {
        assert.deepStrictEqual(
          Object.keys(inherited).filter((name) => name in env),
          [],
        );
      }
      return Promise.resolve();
    });
  });

  test('leaves out the config the environment adds, the askpass of VS Code and what ties git to the git or the app it was started from, as they come from the app the app was started from, not from the user', async () => {
    const inherited = {
      GIT_CONFIG_PARAMETERS: "'core.fsmonitor'='true'",
      GIT_CONFIG_COUNT: '2',
      GIT_CONFIG_KEY_0: 'core.askPass',
      GIT_CONFIG_VALUE_0: 'elsewhere',
      GIT_CONFIG_KEY_1: 'core.hooksPath',
      GIT_CONFIG_VALUE_1: 'elsewhere',
      GIT_ASKPASS: 'askpass.sh',
      VSCODE_GIT_ASKPASS_NODE: 'node',
      VSCODE_GIT_ASKPASS_MAIN: 'askpass-main.js',
      VSCODE_GIT_ASKPASS_EXTRA_ARGS: '',
      VSCODE_GIT_IPC_HANDLE: 'handle',
      GIT_EXEC_PATH: 'elsewhere',
      GIT_NAMESPACE: 'elsewhere',
      GIT_ALTERNATE_OBJECT_DIRECTORIES: 'elsewhere',
      GIT_QUARANTINE_PATH: 'elsewhere',
      GIT_SHALLOW_FILE: 'elsewhere',
      GIT_REFLOG_ACTION: 'elsewhere',
    };
    await withEnv(inherited, () => {
      for (const env of [gitEnv(), gitEnv(true)]) {
        assert.deepStrictEqual(
          Object.keys(inherited).filter((name) => name in env),
          [],
        );
      }
      return Promise.resolve();
    });
  });

  test('keeps the askpass the user set and the files of config they chose, as their own git takes them', async () => {
    const theirs = {
      GIT_ASKPASS: 'askpass.sh',
      SSH_ASKPASS: 'ssh-askpass.sh',
      GIT_CONFIG_GLOBAL: 'global',
      GIT_SSH_COMMAND: 'ssh -i key',
    };
    await withEnv(theirs, () => {
      const env = gitEnv();
      assert.deepStrictEqual(
        Object.fromEntries(
          Object.keys(theirs).map((name) => [name, env[name]]),
        ),
        theirs,
      );
      return Promise.resolve();
    });
  });

  test("runs the real git Git for Windows' launcher starts, with the MSYSTEM and the PATH the launcher gives it, as the launcher's own process slowed each git's start", () => {
    const root = 'C:\\Program Files\\Git';
    const present = new Set([
      `${root}\\usr\\bin\\sh.exe`,
      `${root}\\ucrt64\\bin\\git.exe`,
      `${root}\\mingw64\\bin\\git.exe`,
    ]);
    const exists = (file: string) => present.has(file);
    assert.deepStrictEqual(
      realGit(
        `${root}\\cmd\\git.exe`,
        { Path: 'C:\\Windows', USERPROFILE: 'C:\\Users\\me' },
        'win32',
        exists,
      ),
      {
        command: `${root}\\ucrt64\\bin\\git.exe`,
        env: {
          MSYSTEM: 'UCRT64',
          Path: `${root}\\ucrt64\\bin;${root}\\usr\\bin;C:\\Users\\me\\bin;C:\\Windows`,
        },
      },
    );
    present.add('H:\\home');
    assert.strictEqual(
      realGit(
        `${root}\\cmd\\git.exe`,
        {
          Path: 'C:\\Windows',
          HOMEDRIVE: 'H:',
          HOMEPATH: '\\home',
          USERPROFILE: 'C:\\Users\\me',
        },
        'win32',
        exists,
      )?.env.Path,
      `${root}\\ucrt64\\bin;${root}\\usr\\bin;H:\\home\\bin;C:\\Windows`,
    );
    present.delete(`${root}\\ucrt64\\bin\\git.exe`);
    assert.deepStrictEqual(
      realGit(
        `${root}\\CMD\\Git.exe`,
        { PATH: 'C:\\Windows', HOME: 'D:\\home', MSYSTEM: 'MINGW32' },
        'win32',
        exists,
      ),
      {
        command: `${root}\\mingw64\\bin\\git.exe`,
        env: {
          MSYSTEM: 'MINGW64',
          PATH: `${root}\\mingw64\\bin;${root}\\usr\\bin;D:\\home\\bin;C:\\Windows`,
        },
      },
    );
  });

  test('runs git as found when it is no launcher of a Git for Windows it knows, or outside Windows', () => {
    const root = 'C:\\Program Files\\Git';
    assert.strictEqual(
      realGit(`${root}\\bin\\git.exe`, {}, 'win32', () => true),
      undefined,
    );
    assert.strictEqual(
      realGit(`${root}\\cmd\\git.exe`, {}, 'win32', () => false),
      undefined,
    );
    assert.strictEqual(
      realGit(
        `${root}\\cmd\\git.exe`,
        {},
        'win32',
        (file) => !file.endsWith('sh.exe'),
      ),
      undefined,
    );
    assert.strictEqual(
      realGit('/usr/bin/git', {}, 'linux', () => true),
      undefined,
    );
  });

  test('runs every git refusing a bare repository it was not pointed at and the ext protocol, as a repository merely opened may hold a bare one that runs its hooks', () => {
    assert.deepStrictEqual(gitGuards, [
      '-c',
      'safe.bareRepository=explicit',
      '-c',
      'protocol.ext.allow=never',
    ]);
  });

  test('filters and overrides git and VS Code environment variables case-insensitively on Windows while staying case-sensitive on POSIX', () => {
    const mixed: NodeJS.ProcessEnv = {
      git_dir: 'elsewhere',
      Git_Work_Tree: 'elsewhere',
      git_config_parameters: "'core.fsmonitor'='true'",
      Git_Config_Key_0: 'core.hooksPath',
      vscode_git_askpass_node: 'node',
      git_askpass: 'vscode-askpass.sh',
      lc_all: 'fr_FR.UTF-8',
      git_terminal_prompt: '1',
      Git_Optional_Locks: '1',
      git_flush: '1',
      git_advice: '1',
      git_no_lazy_fetch: '0',
      git_literal_pathspecs: '0',
      KEEP_ME: 'yes',
    };

    const winInherited = inheritedEnv(mixed, 'win32');
    for (const removed of [
      'git_dir',
      'Git_Work_Tree',
      'git_config_parameters',
      'Git_Config_Key_0',
      'vscode_git_askpass_node',
      'git_askpass',
    ]) {
      assert.strictEqual(removed in winInherited, false, removed);
    }
    assert.strictEqual(winInherited.KEEP_ME, 'yes');

    const winUserAskpass = inheritedEnv(
      { git_askpass: 'user-askpass.sh' },
      'win32',
    );
    assert.strictEqual(winUserAskpass.git_askpass, 'user-askpass.sh');

    const undefinedVsCodeWin = inheritedEnv(
      {
        vscode_git_ipc_handle: undefined,
        GIT_ASKPASS: 'user-askpass.sh',
        Path: 'C:\\Windows',
        PATH: undefined,
      },
      'win32',
    );
    assert.deepStrictEqual(undefinedVsCodeWin, {
      GIT_ASKPASS: 'user-askpass.sh',
      Path: 'C:\\Windows',
    });
    assert.strictEqual('PATH' in undefinedVsCodeWin, false);
    assert.strictEqual('vscode_git_ipc_handle' in undefinedVsCodeWin, false);

    const undefinedVsCodePosix = inheritedEnv(
      {
        VSCODE_GIT_ASKPASS_NODE: undefined,
        GIT_ASKPASS: 'user-askpass.sh',
      },
      'linux',
    );
    assert.deepStrictEqual(undefinedVsCodePosix, {
      GIT_ASKPASS: 'user-askpass.sh',
    });

    const winGit = gitEnv(false, mixed, 'win32');
    for (const shadow of [
      'lc_all',
      'git_terminal_prompt',
      'Git_Optional_Locks',
      'git_flush',
      'git_advice',
      'git_no_lazy_fetch',
      'git_literal_pathspecs',
    ]) {
      assert.strictEqual(shadow in winGit, false, shadow);
    }
    assert.strictEqual(winGit.LC_ALL, 'C');
    assert.strictEqual(winGit.GIT_TERMINAL_PROMPT, '0');
    assert.strictEqual(winGit.GIT_OPTIONAL_LOCKS, '0');
    assert.strictEqual(winGit.GIT_FLUSH, '0');
    assert.strictEqual(winGit.GIT_ADVICE, '0');
    assert.strictEqual(winGit.GIT_NO_LAZY_FETCH, '1');
    assert.strictEqual(winGit.GIT_LITERAL_PATHSPECS, '1');

    const posixGit = gitEnv(false, mixed, 'linux');
    assert.strictEqual(posixGit.git_dir, 'elsewhere');
    assert.strictEqual(posixGit.vscode_git_askpass_node, 'node');
    assert.strictEqual(posixGit.git_askpass, 'vscode-askpass.sh');
    assert.strictEqual(posixGit.lc_all, 'fr_FR.UTF-8');
    assert.strictEqual(posixGit.LC_ALL, 'C');

    const overriddenWin = withEnvOverrides(
      { msystem: 'MINGW32', Path: 'C:\\Old', KEEP: '1', UNSET: undefined },
      { MSYSTEM: 'UCRT64', PATH: 'C:\\First', path: 'C:\\Second' },
      'win32',
    );
    assert.deepStrictEqual(overriddenWin, {
      KEEP: '1',
      MSYSTEM: 'UCRT64',
      path: 'C:\\Second',
    });
    assert.strictEqual('UNSET' in overriddenWin, false);

    const clearedWin = withEnvOverrides(
      { Path: 'C:\\Old', KEEP: '1' },
      { PATH: undefined },
      'win32',
    );
    assert.deepStrictEqual(clearedWin, { KEEP: '1' });
    assert.strictEqual('PATH' in clearedWin, false);

    const redefinedWin = withEnvOverrides(
      {},
      { PATH: undefined, Path: 'C:\\New' },
      'win32',
    );
    assert.deepStrictEqual(redefinedWin, { Path: 'C:\\New' });
    assert.strictEqual('PATH' in redefinedWin, false);

    const overriddenPosix = withEnvOverrides(
      { msystem: 'MINGW32', PATH: '/old', KEEP: '1' },
      { MSYSTEM: 'UCRT64', PATH: undefined },
      'linux',
    );
    assert.deepStrictEqual(overriddenPosix, {
      msystem: 'MINGW32',
      KEEP: '1',
      MSYSTEM: 'UCRT64',
    });
    assert.strictEqual('PATH' in overriddenPosix, false);

    const layeredWin = withEnvOverrides(
      withEnvOverrides(
        gitEnv(false, { msystem: 'MINGW32', Path: 'C:\\Base' }, 'win32'),
        { MSYSTEM: 'UCRT64', Path: 'C:\\Git;C:\\Base' },
        'win32',
      ),
      { PATH: 'C:\\Caller', git_flush: '1' },
      'win32',
    );
    assert.strictEqual(layeredWin.MSYSTEM, 'UCRT64');
    assert.strictEqual('msystem' in layeredWin, false);
    assert.strictEqual(layeredWin.PATH, 'C:\\Caller');
    assert.strictEqual('Path' in layeredWin, false);
    assert.strictEqual(layeredWin.git_flush, '1');
    assert.strictEqual('GIT_FLUSH' in layeredWin, false);

    const root = 'C:\\Program Files\\Git';
    const present = new Set([
      `${root}\\usr\\bin\\sh.exe`,
      `${root}\\ucrt64\\bin\\git.exe`,
      'H:\\home',
    ]);
    const exists = (file: string) => present.has(file);
    assert.strictEqual(
      realGit(
        `${root}\\cmd\\git.exe`,
        { path: 'C:\\Windows', userprofile: 'C:\\Users\\lower' },
        'win32',
        exists,
      )?.env.path,
      `${root}\\ucrt64\\bin;${root}\\usr\\bin;C:\\Users\\lower\\bin;C:\\Windows`,
    );
    assert.strictEqual(
      realGit(
        `${root}\\cmd\\git.exe`,
        {
          Path: 'C:\\Windows',
          PATH: undefined,
          homedrive: 'H:',
          homepath: '\\home',
          userprofile: 'C:\\Users\\lower',
        },
        'win32',
        exists,
      )?.env.Path,
      `${root}\\ucrt64\\bin;${root}\\usr\\bin;H:\\home\\bin;C:\\Windows`,
    );
    assert.strictEqual(
      realGit(
        `${root}\\cmd\\git.exe`,
        {
          path: 'C:\\First',
          Path: 'C:\\Second',
          home: 'D:\\lower-home',
          homedrive: 'H:',
          homepath: '\\home',
        },
        'win32',
        exists,
      )?.env.Path,
      `${root}\\ucrt64\\bin;${root}\\usr\\bin;D:\\lower-home\\bin;C:\\Second`,
    );
  });
});
