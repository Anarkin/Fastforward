import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { iconUrl } from '../../../../../tools/commander/shared/icons';
import { iconSourceOf } from '../../../../../tools/commander/page/paneItem';
import { commander, tab, forged } from './commanderFixtures';
import { root, at, folder, file } from './entryFixtures';
import { archiveItem } from './fakeArchives';

suite('Commander tool serving icons', () => {
  test('serves the icon of a file a side lists, and nothing else, as folders keep the icon of the app', async () => {
    const { tool, page, iconsLoaded } = commander({
      [root]: [folder('Users'), file('notes.txt')],
    });
    await tool.show(page, tab);
    const icon = async (query: Record<string, string>) => {
      const response = await tool.icon(
        new URL(
          `app://app${iconUrl({ tab: '1', side: 'left', folder: root, name: 'notes.txt', ...query })}`,
        ),
      );
      return response.ok
        ? [response.headers.get('content-type'), await response.text()]
        : response.status;
    };

    assert.deepStrictEqual(await icon({}), [
      'image/png',
      `icon of ${at('notes.txt')}`,
    ]);
    assert.strictEqual(await icon({ name: 'Users' }), 404);
    assert.strictEqual(await icon({ name: '..' }), 404);
    assert.strictEqual(await icon({ name: 'secret.txt' }), 404);
    assert.strictEqual(await icon({ folder: at('Users') }), 404);
    assert.strictEqual(await icon({ tab: '2' }), 404);
    assert.strictEqual(await icon({ side: 'middle' }), 404);
    assert.deepStrictEqual(iconsLoaded, [at('notes.txt')]);
  });
  test('loads no icon for a row the page dropped before its icon came, taking only tickets it can read', async () => {
    const { tool, page, send, iconsLoaded } = commander({
      [root]: [file('a.zip'), file('b.txt'), file('c.md')],
    });
    await tool.show(page, tab);
    const icon = async (name: string, ticket: string) =>
      (
        await tool.icon(
          new URL(
            `app://app${iconUrl({ tab: '1', side: 'left', folder: root, name }, ticket)}`,
          ),
        )
      ).status;

    await send({ type: 'dropIcons', tickets: ['7'] });
    await send(forged('{ "type": "dropIcons", "tickets": [8] }'));
    await send(forged('{ "type": "dropIcons", "tickets": "9" }'));

    assert.strictEqual(await icon('a.zip', '7'), 404);
    assert.strictEqual(await icon('b.txt', '8'), 200);
    assert.strictEqual(await icon('c.md', '9'), 200);
    assert.deepStrictEqual(iconsLoaded, [at('b.txt'), at('c.md')]);
  });

  test('refuses to call OS icon loading for online-only cloud files and virtual archive entries', async () => {
    const made = commander({
      [root]: [
        { ...file('cloud.exe'), online: true },
        file('pack.zip'),
        file('local.txt'),
      ],
    });
    made.archived.set(at('pack.zip'), [archiveItem('inside.exe')]);
    const { tool, page, send, iconsLoaded } = made;
    await tool.show(page, tab);

    const cloudStatus = (
      await tool.icon(
        new URL(
          `app://app${iconUrl({ tab: '1', side: 'left', folder: root, name: 'cloud.exe' })}`,
        ),
      )
    ).status;
    assert.strictEqual(cloudStatus, 404);
    assert.deepStrictEqual(iconsLoaded, []);

    await send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'pack.zip',
    });
    const archiveStatus = (
      await tool.icon(
        new URL(
          `app://app${iconUrl({ tab: '1', side: 'right', folder: at('pack.zip'), name: 'inside.exe' })}`,
        ),
      )
    ).status;
    assert.strictEqual(archiveStatus, 404);
    assert.deepStrictEqual(iconsLoaded, []);

    assert.strictEqual(
      iconSourceOf(
        'left',
        {
          key: 'cloud.exe',
          entry: { ...file('cloud.exe'), online: true },
          base: 'cloud',
          extension: 'exe',
          repository: false,
        },
        { tab: '1', folder: root },
      ),
      undefined,
    );
    assert.strictEqual(
      iconSourceOf(
        'right',
        {
          key: 'inside.exe',
          entry: file('inside.exe'),
          base: 'inside',
          extension: 'exe',
          repository: false,
        },
        { tab: '1', folder: at('pack.zip'), archive: at('pack.zip') },
      ),
      undefined,
    );
  });
});
