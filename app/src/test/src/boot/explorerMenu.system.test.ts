import { brand } from '../../../lib/shared/brand';
import * as assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { randomUUID } from 'node:crypto';
import { afterAll, suite, test } from 'vitest';
import {
  addExplorerMenu,
  explorerMenuOf,
  keepExplorerMenuIn,
  type RegistryValue,
} from '../../../boot/explorerMenu';
import { strings } from '../../../lib/shared/strings';

const installed = 'C:\\Users\\me\\AppData\\Local\\Programs\\sample';
const executable = `${installed}\\Sample.exe`;

function menuOf(app: string): readonly RegistryValue[] {
  const menu = explorerMenuOf('win32', app, () => true);
  assert.ok(menu);
  return menu;
}

suite.skipIf(process.platform !== 'win32')(
  'Explorer menu in the registry',
  { timeout: 30_000 },
  () => {
    const root = `HKCU\\Software\\${brand.name} Tests ${randomUUID()}`;

    afterAll(() => {
      spawnSync('reg.exe', ['delete', root, '/f']);
    });

    function read(value: RegistryValue): string | undefined {
      const ran = spawnSync(
        'reg.exe',
        [
          'query',
          `${root}\\${value.key}`,
          ...(value.name === undefined ? ['/ve'] : ['/v', value.name]),
        ],
        { encoding: 'utf8' },
      );
      assert.strictEqual(ran.status, 0, ran.stderr);
      return / {4}REG_SZ {4}(.*?)\r?$/m.exec(ran.stdout)?.[1];
    }

    test('writes the entries as they are, keeping the quotes and %V of the command, over those of another copy of the app', async () => {
      await addExplorerMenu(menuOf('C:\\Old place\\Sample.exe'), root);
      const menu = menuOf(
        "C:\\Users\\Jo O'Neil\\AppData\\Local\\Programs\\sample\\Sample.exe",
      );
      await addExplorerMenu(menu, root);
      await addExplorerMenu(menu, root);
      for (const value of menu) {
        assert.strictEqual(read(value), value.data);
      }
    });

    test('writes the entry whole where it is missing, and nothing once it is there, as every start of the app keeps it', async () => {
      const fresh = `${root}\\fresh`;
      const menu = menuOf(executable);

      assert.deepStrictEqual(await keepExplorerMenuIn(menu, fresh), menu);
      assert.deepStrictEqual(await keepExplorerMenuIn(menu, fresh), []);
    });

    test('writes only the values another copy of the app left different, as after a move or a reinstall', async () => {
      const moved = `${root}\\moved`;
      await addExplorerMenu(menuOf('C:\\Old place\\Sample.exe'), moved);
      const menu = menuOf(executable);

      assert.deepStrictEqual(
        await keepExplorerMenuIn(menu, moved),
        menu.filter((value) => value.data !== strings.app.explorerMenuEntry),
      );
      assert.deepStrictEqual(await keepExplorerMenuIn(menu, moved), []);
    });
  },
);
