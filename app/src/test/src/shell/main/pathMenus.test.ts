import * as assert from 'node:assert';
import * as os from 'node:os';
import * as path from 'node:path';
import { afterAll, suite, test } from 'vitest';
import type { PathFacts } from '../../../../lib/shared/pathFacts';
import {
  isAllowedPath,
  isLocalShare,
  shareServerOf,
} from '../../../../lib/main/paths';
import { tabsKey, toolState } from '../../../../shell/main/storage';
import type { ToHost } from '../../../../shell/shared/protocol';
import { FakeHost } from '../../../helpers/fakeHost';
import { closeViews, withView } from '../../../helpers/harness';
import { failOnErrorsLogged, recordingLog } from '../../../helpers/stub';

const forged = (json: string): ToHost => JSON.parse(json);

suite('Path menus and commands', () => {
  const noGit = path.join(os.tmpdir(), 'no-git');

  const { log, error: logged } = recordingLog();
  failOnErrorsLogged(logged);

  afterAll(closeViews);

  test('rejects relative, drive-relative, NUL-containing, device, and untrusted UNC paths on Windows, and Windows-only or double-slash paths on POSIX', () => {
    assert.strictEqual(shareServerOf('\\\\NAS\\work\\file.txt'), 'nas');
    assert.strictEqual(shareServerOf('//NAS/work/file.txt'), 'nas');
    assert.strictEqual(shareServerOf('\\\\?\\C:\\Code'), undefined);
    assert.strictEqual(shareServerOf('\\\\.\\pipe\\x'), undefined);
    assert.strictEqual(shareServerOf('\\\\nas\\..\\other'), undefined);
    assert.strictEqual(shareServerOf('\\\\nas\\work\0'), undefined);
    assert.strictEqual(shareServerOf('C:\\Code'), undefined);

    for (const bad of [
      '',
      'relative\\file.txt',
      'cmd.exe',
      'C:relative',
      '\\Windows\\System32\\cmd.exe',
      '/Windows/System32/cmd.exe',
      'C:\\Code\0.txt',
      '\\\\?\\C:\\Code',
      '\\\\.\\pipe\\x',
      '//?/C:/Code',
      '\\\\attacker\\share\\evil.exe',
      '//attacker/share/evil.exe',
      '\\\\attacker\\..\\other\\x',
    ]) {
      assert.strictEqual(
        isAllowedPath(bad, () => false, 'win32'),
        false,
        bad,
      );
    }
    assert.strictEqual(
      isAllowedPath('C:\\Code', () => false, 'win32'),
      true,
    );
    assert.strictEqual(
      isAllowedPath(
        '\\\\NAS\\work\\file.txt',
        (server) => server === 'nas',
        'win32',
      ),
      true,
    );
    assert.strictEqual(
      isAllowedPath(
        '\\\\wsl.localhost\\Ubuntu\\home\\a.txt',
        isLocalShare,
        'win32',
      ),
      true,
    );
    assert.strictEqual(
      isAllowedPath('\\\\wsl$\\Ubuntu\\home\\a.txt', isLocalShare, 'win32'),
      false,
    );

    for (const badPosix of [
      '',
      'relative/file.txt',
      'C:/foo',
      'C:\\Code',
      '//attacker/share',
      '\\\\nas\\work',
      '/a\0b',
    ]) {
      assert.strictEqual(
        isAllowedPath(badPosix, () => true, 'darwin'),
        false,
        badPosix,
      );
    }
    assert.strictEqual(
      isAllowedPath('/Users/me/repo', () => false, 'darwin'),
      true,
    );
    assert.strictEqual(
      isAllowedPath('/\\literal-backslash', () => false, 'linux'),
      true,
    );
  });

  test('refuses relative, NUL-containing, device, and untrusted UNC paths in pathFacts and pathCommand, allowing a UNC share already opened by the user', async () => {
    const host = new FakeHost();
    host.platform = 'win32';
    const folder: PathFacts = {
      kind: 'folder',
      inRepository: false,
      gitMissing: false,
    };
    const file: PathFacts = { ...folder, kind: 'file' };
    const untrustedPaths = [
      'relative\\file.txt',
      'cmd.exe',
      'C:\\Code\0.txt',
      '\\\\?\\C:\\Code',
      '\\\\.\\pipe\\x',
      '\\\\attacker\\share\\evil.exe',
      '//attacker/share/evil.exe',
      '\\\\attacker\\..\\other\\x',
    ];
    for (const untrusted of untrustedPaths) {
      host.facts.set(untrusted, file);
    }
    host.facts.set('\\\\nas\\work', folder);
    host.facts.set('\\\\nas\\work\\notes.txt', file);
    await withView(
      log,
      [],
      async (view) => {
        for (const untrusted of untrustedPaths) {
          await view.connection.receive({
            type: 'pathFacts',
            ask: 1,
            path: untrusted,
          });
          for (const command of ['openWithSystem', 'view', 'follow']) {
            await view.connection.receive(
              forged(
                JSON.stringify({
                  type: 'pathCommand',
                  path: untrusted,
                  command,
                }),
              ),
            );
          }
        }
        assert.deepStrictEqual(host.factsAsked, []);
        assert.deepStrictEqual(host.openedWithSystem, []);
        assert.deepStrictEqual(view.page.tabs?.tabs ?? [], []);
        assert.strictEqual(view.page.last('pathFacts'), undefined);

        await view.shell.openPaths(['\\\\nas\\work']);
        await view.connection.receive({
          type: 'pathFacts',
          ask: 2,
          path: '\\\\NAS\\work\\notes.txt',
        });
        assert.deepStrictEqual(view.page.last('pathFacts'), {
          type: 'pathFacts',
          ask: 2,
          facts: { kind: 'missing', inRepository: false, gitMissing: false },
        });
        await view.connection.receive({
          type: 'pathFacts',
          ask: 3,
          path: '\\\\nas\\work\\notes.txt',
        });
        assert.deepStrictEqual(view.page.last('pathFacts'), {
          type: 'pathFacts',
          ask: 3,
          facts: file,
        });
        await view.connection.receive(
          forged(
            JSON.stringify({
              type: 'pathCommand',
              path: '\\\\nas\\work\\notes.txt',
              command: 'openWithSystem',
            }),
          ),
        );
        assert.deepStrictEqual(host.openedWithSystem, [
          '\\\\nas\\work\\notes.txt',
        ]);
      },
      true,
      host,
      noGit,
    );
  });

  test('allows a UNC share held by an open tab (including compare sides and commander saved sides) and refuses it again once that tab closes', async () => {
    const host = new FakeHost();
    host.platform = 'win32';
    const file: PathFacts = {
      kind: 'file',
      inRepository: false,
      gitMissing: false,
    };
    host.facts.set('\\\\nas-tab\\work\\a.txt', file);
    host.facts.set('\\\\nas-diff\\repo\\b.txt', file);
    host.facts.set('\\\\nas-side\\inactive\\c.txt', file);
    await withView(
      log,
      [],
      async (view) => {
        const storage = view.store;
        await storage.update(tabsKey, [
          {
            id: 'tab-1',
            tool: 'terminal',
            root: '\\\\NAS-TAB\\work',
          },
          {
            id: 'tab-2',
            tool: 'diff',
            compare: {
              old: 'C:\\local\\old.txt',
              new: '\\\\NAS-DIFF\\repo\\new.txt',
            },
          },
          {
            id: 'tab-3',
            tool: 'commander',
          },
        ]);
        await toolState(storage, 'commander').update('sides', {
          'tab-3': {
            left: 'C:\\local',
            right: '\\\\NAS-SIDE\\inactive',
          },
        });
        const expected = [
          '\\\\nas-tab\\work\\a.txt',
          '\\\\nas-diff\\repo\\b.txt',
          ...(process.platform === 'win32'
            ? ['\\\\nas-side\\inactive\\c.txt']
            : []),
        ];
        for (const allowed of expected) {
          await view.connection.receive(
            forged(
              JSON.stringify({
                type: 'pathCommand',
                path: allowed,
                command: 'openWithSystem',
              }),
            ),
          );
        }
        assert.deepStrictEqual(host.openedWithSystem, expected);

        await storage.update(tabsKey, []);
        host.openedWithSystem.length = 0;
        await view.connection.receive(
          forged(
            JSON.stringify({
              type: 'pathCommand',
              path: '\\\\nas-tab\\work\\a.txt',
              command: 'openWithSystem',
            }),
          ),
        );
        assert.deepStrictEqual(host.openedWithSystem, []);
      },
      true,
      host,
      noGit,
    );
  });

  test('normalizes paths before following links and re-checks the normalized result', async () => {
    const host = new FakeHost();
    host.platform = 'win32';
    const file: PathFacts = {
      kind: 'file',
      inRepository: false,
      gitMissing: false,
    };
    host.facts.set('C:\\Code\\notes.md', file);
    await withView(
      log,
      [],
      async (view) => {
        await view.connection.receive(
          forged(
            JSON.stringify({
              type: 'pathCommand',
              path: 'C:/Code/sub/../notes.md',
              command: 'follow',
            }),
          ),
        );
        assert.deepStrictEqual(host.factsAsked, ['C:\\Code\\notes.md']);
        assert.deepStrictEqual(
          view.page.tabs?.tabs.map((tab) => [tab.tool, tab.root]),
          [['viewer', 'C:\\Code\\notes.md']],
        );
      },
      true,
      host,
      noGit,
    );
  });
});
