import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import {
  TaskbarIds,
  appId,
  taskbarBase,
  taskbarDetails,
} from '../../../boot/taskbarIds';

const ids = (
  perWindow: boolean,
  windows: readonly string[],
  given: TaskbarIds,
) => windows.map((window) => given.of(window, perWindow));

suite('Taskbar IDs', () => {
  test('groups every window under the ID of the app, the one its shortcuts are made with, so the app pinned holds its windows, a development build under one of its own beside it', () => {
    const packaged: unknown = JSON.parse(
      fs.readFileSync(path.join(__dirname, '../../../../package.json'), 'utf8'),
    );
    assert.deepStrictEqual(
      { build: { appId } },
      {
        build: {
          appId: Reflect.get(
            Object(Reflect.get(Object(packaged), 'build')),
            'appId',
          ),
        },
      },
    );
    assert.strictEqual(taskbarBase(false), appId);
    assert.strictEqual(taskbarBase(true), `${appId}.development`);
    assert.deepStrictEqual(
      ids(false, ['1', '2', '3'], new TaskbarIds('base')),
      ['base', 'base', 'base'],
    );
  });

  test("gives each window a button of its own on the taskbar, the first the app's ID, so it stays with the app pinned, and each other the lowest number free, so Windows keeps no new ID for every window ever opened", () => {
    const given = new TaskbarIds('base');
    assert.deepStrictEqual(ids(true, ['1', '2', '3'], given), [
      'base',
      'base.window.2',
      'base.window.3',
    ]);
    given.forget('2');
    assert.deepStrictEqual(ids(true, ['4', '1', '3'], given), [
      'base.window.2',
      'base',
      'base.window.3',
    ]);
    given.forget('1');
    assert.strictEqual(given.of('5', true), 'base');
  });

  test('frees the numbers of the windows grouped again, so a window splits off afresh from the first once it is turned on again', () => {
    const given = new TaskbarIds('base');
    ids(true, ['1', '2', '3'], given);
    assert.deepStrictEqual(ids(false, ['1', '2', '3'], given), [
      'base',
      'base',
      'base',
    ]);
    assert.deepStrictEqual(ids(true, ['3', '1'], given), [
      'base',
      'base.window.2',
    ]);
  });

  test('starts the app from a button of any window pinned, with its icon and name, rather than the program alone, the app of a development build named after the program; an installed app shows the icon of its program, as the taskbar reads no file inside the asar the page is in and drew the button of each window but the first blank, and a development build the icon file beside its page, as its program is Electron', () => {
    const app = {
      icon: 'C:\\Sample\\dist\\icon.ico',
      program: 'C:\\Program Files\\Sample\\Sample.exe',
      appPath: undefined,
      name: 'Sample',
    };
    assert.deepStrictEqual(taskbarDetails('base.window.2', app), {
      appId: 'base.window.2',
      appIconPath: 'C:\\Program Files\\Sample\\Sample.exe',
      appIconIndex: 0,
      relaunchCommand: '"C:\\Program Files\\Sample\\Sample.exe"',
      relaunchDisplayName: 'Sample',
    });
    const development = taskbarDetails('base', {
      ...app,
      program: 'C:\\app\\electron.exe',
      appPath: 'C:\\app',
    });
    assert.deepStrictEqual(
      [
        development.relaunchCommand,
        development.appIconPath,
        development.appIconIndex,
      ],
      ['"C:\\app\\electron.exe" "C:\\app"', 'C:\\Sample\\dist\\icon.ico', 0],
    );
  });
});
