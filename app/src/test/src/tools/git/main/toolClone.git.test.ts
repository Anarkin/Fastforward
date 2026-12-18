import * as assert from 'node:assert';
import * as fs from 'node:fs';
import { createServer, type Server } from 'node:http';
import * as os from 'node:os';
import * as path from 'node:path';
import { pathToFileURL } from 'node:url';
import { afterAll, beforeAll, suite, test, vi } from 'vitest';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { sameRoot } from '../../../../../lib/main/paths';
import { cloneFolderKey } from '../../../../../tools/git/main/storage';
import { cloneRepository } from '../../../../../tools/git/main/clone';
import type { CloneView } from '../../../../../tools/git/shared/clone';
import {
  tempRepository,
  type TempRepository,
} from '../../../../helpers/repositories';
import { waitFor } from '../../../../helpers/fixtures';
import {
  recordingLog,
  failOnErrorsLogged,
  takeErrorsLogged,
} from '../../../../helpers/stub';
import {
  closeViews,
  gitState,
  shownTabs,
  withView,
  type OpenView,
} from '../../../../helpers/harness';
import { FakeHost } from '../../../../helpers/fakeHost';
import { withNotices } from '../../../../helpers/fakePage';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

function views(view: OpenView): (CloneView | undefined)[] {
  return view.page.messages.flatMap((message) =>
    message.type === 'clone' ? [message.view] : [],
  );
}

function lastView(view: OpenView): CloneView | undefined {
  return view.page.last('clone')?.view;
}

suite('Git tool cloning repositories', () => {
  let folder: string;
  let source: TempRepository;
  let url: string;
  let hanging: Server;
  let hangingUrl: string;

  const { log, error: logged, info } = recordingLog();
  failOnErrorsLogged(logged);

  beforeAll(async () => {
    folder = tempFolder('clone');
    source = await tempRepository(path.join(folder, 'source'));
    await source.commit('first', { 'readme.md': '# source\n' });
    await source.commit('second');
    url = pathToFileURL(source.root).href;
    hanging = createServer(() => undefined);
    await new Promise<void>((listening) =>
      hanging.listen(0, '127.0.0.1', listening),
    );
    const address = hanging.address();
    assert.ok(address !== null && typeof address === 'object');
    hangingUrl = `http://127.0.0.1:${address.port}/app.git`;
  });

  afterAll(async () => {
    hanging.closeAllConnections();
    hanging.close();
    await closeViews();
    removeFolder(folder);
  });

  function into(name: string): string {
    const made = path.join(folder, name);
    fs.mkdirSync(made, { recursive: true });
    return made;
  }

  test('offers the folder last cloned into, or the home folder, with the URL on the clipboard only when it is one that clones', async () => {
    const host = new FakeHost();
    host.clipboard = 'git@github.com:someone/Sample.git\n';
    await withView(
      log,
      [],
      async (view) => {
        await view.connection.receive({ type: 'openClone' });
        assert.deepStrictEqual(lastView(view), {
          kind: 'form',
          url: 'git@github.com:someone/Sample.git',
          folder: os.homedir(),
          name: '',
        });
        await view.connection.receive({ type: 'closeClone' });
        assert.strictEqual(lastView(view), undefined);
        host.clipboard = 'not a URL';
        await gitState(view.store).update(cloneFolderKey, folder);
        await view.connection.receive({ type: 'openClone' });
        assert.deepStrictEqual(lastView(view), {
          kind: 'form',
          url: '',
          folder,
          name: '',
        });
      },
      true,
      host,
    );
  });

  test('offers the folder the commander clones into, with the URL on the clipboard, in place of a form shown already', async () => {
    const host = new FakeHost();
    host.clipboard = 'git@github.com:someone/Sample.git\n';
    const here = into('here');
    await withView(
      log,
      [],
      async (view) => {
        await gitState(view.store).update(cloneFolderKey, folder);
        await view.connection.receive({ type: 'openClone' });
        await view.view.cloneInto(here);
        assert.deepStrictEqual(lastView(view), {
          kind: 'form',
          url: 'git@github.com:someone/Sample.git',
          folder: here,
          name: '',
        });
      },
      true,
      host,
    );
  });

  test('clones into the folder and name asked for, showing its progress, then closes the dialog and opens the repository in a tab, remembering the folder', async () => {
    const parent = into('cloned');
    const target = path.join(parent, 'app');
    await withView(log, [], async (view) => {
      await view.connection.receive({ type: 'openClone' });
      await view.connection.receive({
        type: 'clone',
        url: ` ${url} `,
        folder: parent,
        name: 'app',
      });
      await view.view.idle();
      const shown = views(view);
      assert.deepStrictEqual(shown[1], { kind: 'running', url, target });
      assert.ok(
        shown.some(
          (each) =>
            each?.kind === 'running' &&
            each.progress?.phase === 'Receiving objects',
        ),
        JSON.stringify(shown),
      );
      assert.strictEqual(shown.at(-1), undefined);
      assert.ok(fs.existsSync(path.join(target, 'readme.md')));
      const tabs = shownTabs(view.page);
      assert.ok(tabs?.active && sameRoot(tabs.active, target));
      assert.ok(view.page.last('repository')?.headCommit);
      assert.strictEqual(gitState(view.store).get(cloneFolderKey), parent);
      assert.strictEqual(view.page.last('notice'), undefined);
      assert.ok(info.includes(`Cloned ${url} into ${target}`));
    });
  });

  test('ignores clone requests when the clone dialog is closed, reloaded, or already finished, while allowing retries on an open dialog', async () => {
    const parent = into('unopened-clone');
    const missing = pathToFileURL(path.join(folder, 'missing-retry')).href;
    await withView(log, [], async (view) => {
      await view.connection.receive({
        type: 'clone',
        url,
        folder: parent,
        name: 'without-open',
      });
      await view.connection.receive({ type: 'openClone' });
      await view.connection.receive({ type: 'closeClone' });
      await view.connection.receive({
        type: 'clone',
        url,
        folder: parent,
        name: 'after-close',
      });
      await view.connection.receive({ type: 'openClone' });
      await view.connection.receive({ type: 'ready' });
      await view.connection.receive({
        type: 'clone',
        url,
        folder: parent,
        name: 'after-reload',
      });
      await view.view.idle();
      assert.deepStrictEqual(fs.readdirSync(parent), []);

      await view.connection.receive({ type: 'openClone' });
      await view.connection.receive({
        type: 'clone',
        url: missing,
        folder: parent,
        name: 'retried',
      });
      await view.view.idle();
      takeErrorsLogged(
        logged,
        /^Cloning file:.+ failed$/,
        /does not appear to be a git repository/,
      );
      assert.strictEqual(lastView(view)?.kind, 'form');
      await view.connection.receive({
        type: 'clone',
        url,
        folder: parent,
        name: 'retried',
      });
      await view.view.idle();
      assert.deepStrictEqual(fs.readdirSync(parent), ['retried']);
      assert.strictEqual(lastView(view), undefined);

      await view.connection.receive({
        type: 'clone',
        url,
        folder: parent,
        name: 'after-done',
      });
      await view.view.idle();
      assert.deepStrictEqual(fs.readdirSync(parent), ['retried']);
    });
  });

  test('does not reopen the clone dialog if closed while reading the clipboard, nor cache a stale form while a clone is running', async () => {
    const parent = into('clipboard-race');
    const host = new FakeHost();
    let releaseClipboard!: (text: string) => void;
    host.clipboardText = () =>
      new Promise<string>((resolve) => {
        releaseClipboard = resolve;
      });
    await withView(
      log,
      [],
      async (view) => {
        const opening = view.connection.receive({ type: 'openClone' });
        await view.connection.receive({ type: 'closeClone' });
        releaseClipboard('git@github.com:someone/Late.git');
        await opening;
        assert.strictEqual(lastView(view), undefined);

        let clipboardReads = 0;
        host.clipboardText = () => {
          clipboardReads++;
          return Promise.resolve('git@github.com:someone/First.git');
        };
        await view.connection.receive({ type: 'openClone' });
        await view.connection.receive({
          type: 'clone',
          url,
          folder: parent,
          name: 'app',
        });
        await view.connection.receive({ type: 'closeClone' });
        clipboardReads = 0;
        host.clipboardText = () => {
          clipboardReads++;
          return Promise.resolve('git@github.com:someone/Stale.git');
        };
        await view.connection.receive({ type: 'openClone' });
        assert.strictEqual(lastView(view)?.kind, 'running');
        assert.strictEqual(clipboardReads, 0);
        await view.view.idle();
        host.clipboardText = () =>
          Promise.resolve('git@github.com:someone/Fresh.git');
        await view.connection.receive({ type: 'openClone' });
        assert.strictEqual(lastView(view)?.kind, 'form');
        assert.strictEqual(
          lastView(view)?.kind === 'form' ? lastView(view)?.url : undefined,
          'git@github.com:someone/Fresh.git',
        );
      },
      true,
      host,
    );
  });

  test("refuses to clone into a folder that isn't empty, or with a URL or name that can't clone, saying why in the dialog and running no git", async () => {
    const parent = into('refused');
    fs.mkdirSync(path.join(parent, 'taken'));
    fs.writeFileSync(path.join(parent, 'taken', 'kept.txt'), 'kept\n');
    await withView(log, [], async (view) => {
      await view.connection.receive({ type: 'openClone' });
      for (const [asked, message] of [
        [
          { url, folder: parent, name: 'taken' },
          strings.clone.taken(path.join(parent, 'taken')),
        ],
        [
          { url: '--upload-pack=x', folder: parent, name: 'app' },
          "The URL can't start with -",
        ],
        [
          { url: 'ext::sh -c x', folder: parent, name: 'app' },
          "ext:: URLs run commands, so they aren't cloned",
        ],
        [
          { url: 'fd::7/repo', folder: parent, name: 'app' },
          "That repository address isn't supported",
        ],
        [
          { url: 'ftp://example.com/repo.git', folder: parent, name: 'app' },
          "That repository address isn't supported",
        ],
        [
          {
            url: '\\\\attacker.example\\share\\repo.git',
            folder: parent,
            name: 'app',
          },
          "That repository address isn't supported",
        ],
        [
          {
            url: '//attacker.example/share/repo.git',
            folder: parent,
            name: 'app',
          },
          "That repository address isn't supported",
        ],
        [
          {
            url: 'file://attacker.example/share/repo.git',
            folder: parent,
            name: 'app',
          },
          "That repository address isn't supported",
        ],
        [
          { url: '\\\\.\\C:\\repo', folder: parent, name: 'app' },
          "That repository address isn't supported",
        ],
        [{ url, folder: parent, name: '..' }, strings.clone.badName('..')],
        [
          { url, folder: 'relative', name: 'app' },
          strings.clone.notFullPath('relative'),
        ],
        [
          { url, folder: path.join(parent, 'missing'), name: 'app' },
          strings.clone.noFolder(path.join(parent, 'missing')),
        ],
      ] as const) {
        await view.connection.receive({ type: 'clone', ...asked });
        assert.deepStrictEqual(lastView(view), {
          kind: 'form',
          ...asked,
          message,
        });
      }
      await view.view.idle();
      assert.deepStrictEqual(fs.readdirSync(parent).toSorted(), ['taken']);
      assert.strictEqual(shownTabs(view.page)?.tabs.length ?? 0, 0);
    });
  });

  test('says in the dialog why git could not clone, removing what it left and keeping what was asked for', async () => {
    const parent = into('failing');
    const missing = pathToFileURL(path.join(folder, 'missing')).href;
    await withView(log, [], async (view) => {
      await view.connection.receive({ type: 'openClone' });
      await view.connection.receive({
        type: 'clone',
        url: missing,
        folder: parent,
        name: 'app',
      });
      await view.view.idle();
      const shown = lastView(view);
      assert.ok(shown?.kind === 'form', JSON.stringify(shown));
      assert.deepStrictEqual(
        { ...shown, message: undefined },
        {
          kind: 'form',
          url: missing,
          folder: parent,
          name: 'app',
          message: undefined,
        },
      );
      assert.ok(
        plainOf(shown.message ?? '').includes(
          'does not appear to be a git repository',
        ),
        plainOf(shown.message ?? ''),
      );
      assert.deepStrictEqual(fs.readdirSync(parent), []);
      assert.strictEqual(shownTabs(view.page)?.tabs.length ?? 0, 0);
      takeErrorsLogged(
        logged,
        /^Cloning file:.+ failed$/,
        /does not appear to be a git repository/,
      );
    });
  });

  test('keeps cloning once the dialog is closed, saying in a notice when it is done and opening the repository', async () => {
    const parent = into('background');
    const target = path.join(parent, 'app');
    await withView(log, [], async (view) => {
      await withNotices(view.page, 'info', async (notices) => {
        await view.connection.receive({ type: 'openClone' });
        await view.connection.receive({
          type: 'clone',
          url,
          folder: parent,
          name: 'app',
        });
        await view.connection.receive({ type: 'closeClone' });
        await view.view.idle();
        assert.deepStrictEqual(notices, [`Cloned "${url}" into "${target}"`]);
      });
      assert.strictEqual(lastView(view), undefined);
      const tabs = shownTabs(view.page);
      assert.ok(tabs?.active && sameRoot(tabs.active, target));
    });
  });

  test('says in a notice why a clone in the background failed, showing what was asked for in the dialog again', async () => {
    const parent = into('background-failing');
    const missing = pathToFileURL(path.join(folder, 'missing')).href;
    await withView(log, [], async (view) => {
      await withNotices(view.page, 'error', async (notices) => {
        await view.connection.receive({ type: 'openClone' });
        await view.connection.receive({
          type: 'clone',
          url: missing,
          folder: parent,
          name: 'app',
        });
        await view.connection.receive({ type: 'closeClone' });
        await view.view.idle();
        assert.strictEqual(notices.length, 1);
        assert.ok(
          notices[0].startsWith(`Couldn't clone "${missing}". `),
          notices[0],
        );
      });
      assert.strictEqual(lastView(view), undefined);
      await view.connection.receive({ type: 'openClone' });
      const shown = lastView(view);
      assert.ok(shown?.kind === 'form' && shown.message !== undefined);
      assert.strictEqual(shown.url, missing);
      assert.strictEqual(shown.name, 'app');
      takeErrorsLogged(logged, /^Cloning file:.+ failed$/, /does not appear/);
    });
  });

  test('leaves the user and password of a URL out of the log and the notices, as git leaves them out of what it says', async () => {
    const parent = into('credentials');
    const missing = createServer((_request, response) => {
      response.statusCode = 404;
      response.end();
    });
    await new Promise<void>((listening) =>
      missing.listen(0, '127.0.0.1', listening),
    );
    const address = missing.address();
    assert.ok(address !== null && typeof address === 'object');
    const shown = `http://127.0.0.1:${address.port}/app.git`;
    const asked = shown.replace('//', '//x-token:ghp_secret@');
    try {
      await withView(log, [], async (view) => {
        await withNotices(view.page, 'error', async (notices) => {
          await view.connection.receive({ type: 'openClone' });
          await view.connection.receive({
            type: 'clone',
            url: asked,
            folder: parent,
            name: 'app',
          });
          await view.connection.receive({ type: 'closeClone' });
          await view.view.idle();
          assert.strictEqual(notices.length, 1);
          assert.ok(
            notices[0].startsWith(`Couldn't clone "${shown}". `),
            notices[0],
          );
        });
        for (const line of [
          ...info,
          ...logged.map((entry) =>
            entry instanceof Error ? `${entry.stack}` : String(entry),
          ),
        ]) {
          assert.doesNotMatch(line, /x-token|ghp_secret/, line);
        }
        takeErrorsLogged(
          logged,
          /^Cloning http:\/\/127\.0\.0\.1:\d+\/app\.git failed$/,
          /not found|404/,
        );
        assert.ok(
          info.includes(`Cloning ${shown} into ${path.join(parent, 'app')}`),
        );
      });
    } finally {
      missing.close();
    }
  });

  test('clones once when asked twice at once, as a second git refused the folder and removed what the first was cloning into it', async () => {
    const parent = into('twice');
    const target = path.join(parent, 'app');
    await withView(log, [], async (view) => {
      await view.connection.receive({ type: 'openClone' });
      const ask = { type: 'clone', url, folder: parent, name: 'app' } as const;
      await Promise.all([
        view.connection.receive(ask),
        view.connection.receive(ask),
      ]);
      await view.view.idle();
      assert.ok(fs.existsSync(path.join(target, 'readme.md')));
      assert.strictEqual(
        info.filter((line) => line === `Cloning ${url} into ${target}`).length,
        1,
      );
      assert.strictEqual(lastView(view), undefined);
    });
  });

  test('stops a clone on asking, removing the folder it made and giving back the form as it was', async () => {
    const parent = into('stopped');
    await withView(log, [], async (view) => {
      await view.connection.receive({ type: 'openClone' });
      await view.connection.receive({
        type: 'clone',
        url: hangingUrl,
        folder: parent,
        name: 'app',
      });
      assert.strictEqual(lastView(view)?.kind, 'running');
      await waitFor(
        () => hanging.listening && fs.readdirSync(parent).length > 0,
        'git to make the folder it clones into',
      );
      await view.connection.receive({ type: 'stopClone' });
      await view.view.idle();
      assert.deepStrictEqual(lastView(view), {
        kind: 'form',
        url: hangingUrl,
        folder: parent,
        name: 'app',
      });
      assert.deepStrictEqual(fs.readdirSync(parent), []);
      assert.ok(info.includes(`Stopped cloning ${hangingUrl}`));
    });
  });

  test('removes only the folder git cloned into once a clone is stopped, keeping what was put where the clone was to go meanwhile, as removing the folder asked for deleted it', async () => {
    const parent = into('stopped-meanwhile');
    await withView(log, [], async (view) => {
      await view.connection.receive({ type: 'openClone' });
      await view.connection.receive({
        type: 'clone',
        url: hangingUrl,
        folder: parent,
        name: 'app',
      });
      await waitFor(
        () => fs.readdirSync(parent).length > 0,
        'git to make the folder it clones into',
      );
      fs.mkdirSync(path.join(parent, 'app'), { recursive: true });
      fs.writeFileSync(path.join(parent, 'app', 'kept.txt'), 'kept');
      await view.connection.receive({ type: 'stopClone' });
      await view.view.idle();
      assert.deepStrictEqual(fs.readdirSync(parent), ['app']);
      assert.ok(fs.existsSync(path.join(parent, 'app', 'kept.txt')));
    });
  });

  test('keeps an empty folder cloned into once a clone into it is stopped, emptying it', async () => {
    const parent = into('stopped-into-empty');
    fs.mkdirSync(path.join(parent, 'app'));
    await withView(log, [], async (view) => {
      await view.connection.receive({ type: 'openClone' });
      await view.connection.receive({
        type: 'clone',
        url: hangingUrl,
        folder: parent,
        name: 'app',
      });
      await view.connection.receive({ type: 'stopClone' });
      await view.view.idle();
      assert.deepStrictEqual(fs.readdirSync(parent), ['app']);
      assert.deepStrictEqual(fs.readdirSync(path.join(parent, 'app')), []);
    });
  });

  test('tells the page whether a folder and name can be cloned into', async () => {
    const parent = into('checked');
    fs.writeFileSync(path.join(parent, 'file'), '');
    await withView(log, [], async (view) => {
      await view.connection.receive({
        type: 'checkCloneTarget',
        folder: parent,
        name: 'free',
      });
      assert.strictEqual(view.page.last('cloneTarget'), undefined);

      await view.connection.receive({ type: 'openClone' });
      for (const [name, problem] of [
        ['free', undefined],
        ['file', strings.clone.taken(path.join(parent, 'file'))],
        ['a/b', strings.clone.badName('a/b')],
      ] as const) {
        await view.connection.receive({
          type: 'checkCloneTarget',
          folder: parent,
          name,
        });
        assert.deepStrictEqual(view.page.last('cloneTarget'), {
          type: 'cloneTarget',
          folder: parent,
          name,
          ...(problem !== undefined && { problem }),
        });
      }
    });
  });

  test('asks the system for the folder to clone into, starting from the one in the dialog, and tells the page the one picked', async () => {
    const picked = into('picked');
    const host = new FakeHost();
    host.folder = picked;
    await withView(
      log,
      [],
      async (view) => {
        await view.connection.receive({
          type: 'chooseCloneFolder',
          folder: folder,
        });
        assert.deepStrictEqual(host.foldersAsked, []);

        await view.connection.receive({ type: 'openClone' });
        await view.connection.receive({
          type: 'chooseCloneFolder',
          folder: folder,
        });
        assert.deepStrictEqual(host.foldersAsked, [['clone', folder]]);
        assert.deepStrictEqual(view.page.last('cloneFolder'), {
          type: 'cloneFolder',
          folder: picked,
        });
        await view.connection.receive({
          type: 'chooseCloneFolder',
          folder: '\\\\attacker.example\\share',
        });
        await view.connection.receive({
          type: 'chooseCloneFolder',
          folder: '\\\\.\\pipe\\x',
        });
        assert.deepStrictEqual(host.foldersAsked, [
          ['clone', folder],
          ['clone', os.homedir()],
          ['clone', os.homedir()],
        ]);
        host.folder = undefined;
        view.page.clear();
        await view.connection.receive({
          type: 'chooseCloneFolder',
          folder: folder,
        });
        assert.strictEqual(view.page.last('cloneFolder'), undefined);
      },
      true,
      host,
    );
  });

  test('keeps running state through placeClone so an overlapping clone cannot start while renaming', async () => {
    const parent = into('place-overlap');
    const target = path.join(parent, 'app');
    const realTarget = path.join(fs.realpathSync.native(parent), 'app');
    const placing = Promise.withResolvers<void>();
    const release = Promise.withResolvers<void>();
    const originalRename = fs.promises.rename.bind(fs.promises);
    let intercepted = false;
    const rename = vi
      .spyOn(fs.promises, 'rename')
      .mockImplementation(async (from, to) => {
        const text = String(to);
        if (!intercepted && (text === target || text === realTarget)) {
          intercepted = true;
          placing.resolve();
          await release.promise;
        }
        return originalRename(from, to);
      });
    try {
      await withView(log, [], async (view) => {
        await view.connection.receive({ type: 'openClone' });
        await view.connection.receive({
          type: 'clone',
          url,
          folder: parent,
          name: 'app',
        });
        await placing.promise;

        await view.connection.receive({ type: 'openClone' });
        assert.strictEqual(lastView(view)?.kind, 'running');
        await view.connection.receive({
          type: 'clone',
          url,
          folder: parent,
          name: 'second',
        });
        release.resolve();
        await view.view.idle();
        assert.deepStrictEqual(fs.readdirSync(parent), ['app']);
      });
    } finally {
      release.resolve();
      rename.mockRestore();
    }
  });

  test('blocks non-allowlisted git transport protocols at the git process boundary', async () => {
    const parent = into('protocol-allowlist');
    await assert.rejects(
      cloneRepository(source.gitPath, parent, 'fd::99/repo', 'blocked'),
      /transport 'fd' not allowed/,
    );
    assert.deepStrictEqual(fs.readdirSync(parent), []);
  });
});
