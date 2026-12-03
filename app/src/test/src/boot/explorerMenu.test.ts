import { brand } from '../../../lib/shared/brand';
import * as assert from 'node:assert';
import { spawnSync } from 'node:child_process';
import { suite, test } from 'vitest';
import { pathsOf } from '../../../boot/commandLine';
import {
  explorerMenuOf,
  valuesInQuery,
  type RegistryValue,
} from '../../../boot/explorerMenu';
import { strings } from '../../../lib/shared/strings';

const installed = 'C:\\Users\\me\\AppData\\Local\\Programs\\sample';
const executable = `${installed}\\Sample.exe`;
const exists = (file: string) =>
  file === `${installed}\\Uninstall ${brand.name}.exe`;

function menuOf(app: string): readonly RegistryValue[] {
  const menu = explorerMenuOf('win32', app, () => true);
  assert.ok(menu);
  return menu;
}

suite('Explorer menu', () => {
  test('reads the values a query of the registry prints under each key of the menu, the default one by its parentheses, as Windows names it in its own language', () => {
    const folder = `Software\\Classes\\Directory\\shell\\${brand.name}`;
    const inside = `Software\\Classes\\Directory\\Background\\shell\\${brand.name}`;
    const command = `"${executable}" -- "%V\\."`;
    const output = [
      '',
      `HKEY_CURRENT_USER\\${folder}`,
      `    (Standard)    REG_SZ    ${strings.app.explorerMenuEntry}`,
      `    Icon    REG_SZ    ${executable}`,
      `    Position    REG_SZ    Top`,
      '',
      `HKEY_CURRENT_USER\\${folder}\\command`,
      `    (Standard)    REG_SZ    ${command}`,
      '',
      `HKEY_CURRENT_USER\\${inside}`,
      `    Icon    REG_SZ    ${executable}`,
      '',
    ].join('\r\n');

    assert.deepStrictEqual(
      valuesInQuery(output, [folder, `${folder}\\command`, inside]),
      [
        { key: folder, name: undefined, data: strings.app.explorerMenuEntry },
        { key: folder, name: 'Icon', data: executable },
        { key: `${folder}\\command`, name: undefined, data: command },
        { key: inside, name: 'Icon', data: executable },
      ],
    );
  });

  test('is added only by the app installed on Windows, not when run from the source or the unpacked build, as only the uninstaller removes it', () => {
    assert.strictEqual(explorerMenuOf('linux', executable, exists), undefined);
    assert.strictEqual(explorerMenuOf('darwin', executable, exists), undefined);
    assert.strictEqual(
      explorerMenuOf(
        'win32',
        'C:\\Code\\Sample\\app\\release\\win-unpacked\\Sample.exe',
        exists,
      ),
      undefined,
    );
    assert.notStrictEqual(
      explorerMenuOf('win32', executable, exists),
      undefined,
    );
  });

  test('opens the folder or the file right-clicked, or the folder whose empty space was, in the app, showing its icon and a label from the strings, which is why the app adds it rather than the installer', () => {
    const folder = `Software\\Classes\\Directory\\shell\\${brand.name}`;
    const inside = `Software\\Classes\\Directory\\Background\\shell\\${brand.name}`;
    const file = `Software\\Classes\\*\\shell\\${brand.name}`;
    const command = `"${executable}" -- "%V\\."`;
    assert.deepStrictEqual(explorerMenuOf('win32', executable, exists), [
      { key: folder, name: undefined, data: strings.app.explorerMenuEntry },
      { key: folder, name: 'Icon', data: executable },
      { key: `${folder}\\command`, name: undefined, data: command },
      { key: inside, name: undefined, data: strings.app.explorerMenuEntry },
      { key: inside, name: 'Icon', data: executable },
      { key: `${inside}\\command`, name: undefined, data: command },
      { key: file, name: undefined, data: strings.app.explorerMenuEntry },
      { key: file, name: 'Icon', data: executable },
      {
        key: `${file}\\command`,
        name: undefined,
        data: `"${executable}" -- "%1"`,
      },
    ]);
  });

  test.skipIf(process.platform !== 'win32')(
    'hands the app the folder or the file whole, a drive root included, as the backslash ending one would escape the closing quote',
    () => {
      const app = `"${process.execPath}"`;
      const commands = menuOf(process.execPath)
        .filter((value) => value.key.endsWith('\\command'))
        .map((value) => value.data);
      assert.strictEqual(commands.length, 3);
      for (const command of commands) {
        assert.ok(command.startsWith(app), command);
        const ofFile = command.includes('%1');
        const placeholder = ofFile ? '%1' : '%V';
        for (const folder of ofFile
          ? ['C:\\notes.txt', 'D:\\My repo\\a b.md', '\\\\server\\share\\x.txt']
          : ['C:\\', 'D:\\My repo', '\\\\server\\share\\repo']) {
          const ran = spawnSync(
            process.execPath,
            [
              `-e "process.stdout.write(JSON.stringify(process.argv))"${command
                .slice(app.length)
                .replace(placeholder, folder)}`,
            ],
            { argv0: app, windowsVerbatimArguments: true, encoding: 'utf8' },
          );
          assert.strictEqual(ran.status, 0, ran.stderr);
          const argv: unknown = JSON.parse(ran.stdout);
          assert.ok(
            Array.isArray(argv) &&
              argv.every((arg): arg is string => typeof arg === 'string'),
          );
          assert.deepStrictEqual(pathsOf(argv, false, 'E:\\'), [folder]);
        }
      }
    },
    30_000,
  );
});
