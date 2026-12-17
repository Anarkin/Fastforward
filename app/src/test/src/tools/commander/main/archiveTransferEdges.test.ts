import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { waitFor } from '../../../../helpers/fixtures';
import { commander, tab } from './commanderFixtures';
import { root, at, folder, file } from './entryFixtures';
import { withCopiesFolder } from './copiesFixtures';
import { archiveItem, zipped } from './fakeArchives';

suite('Commander archive transfer edges', () => {
  let copiesFolder: string;

  withCopiesFolder((made) => {
    copiesFolder = made;
  });

  test('forgets a cached password in transferIn when addItems refuses with needsPassword so retrying prompts again', async () => {
    const {
      tool,
      page,
      send,
      archived,
      secrets,
      copies,
      changedInArchives,
      notices,
    } = commander({ [root]: [file('a.zip'), file('new.txt')] });
    archived.set(at('a.zip'), [
      { ...archiveItem('secret.txt'), encrypted: true },
    ]);
    secrets.set(at('a.zip'), 'right');
    copies.addChecksPassword = true;
    await tool.show(page, tab);
    await send({ type: 'enterArchive', tab: '1', side: 'left', name: 'a.zip' });

    const first = send({
      type: 'transfer',
      tab: '1',
      side: 'right',
      folder: root,
      names: ['new.txt'],
      target: at('a.zip'),
      move: false,
    });
    await waitFor(
      () => page.of('askPassword').length === 1,
      'first password prompt',
    );
    await send({
      type: 'password',
      ask: page.of('askPassword')[0]?.ask ?? 0,
      password: 'wrong',
    });
    await first;
    await waitFor(() => notices.length === 1, 'wrong password refusal');
    assert.deepStrictEqual(changedInArchives, []);

    const second = send({
      type: 'transfer',
      tab: '1',
      side: 'right',
      folder: root,
      names: ['new.txt'],
      target: at('a.zip'),
      move: false,
    });
    await waitFor(
      () => page.of('askPassword').length === 2,
      'second password prompt after cached wrong password cleared',
    );
    await send({
      type: 'password',
      ask: page.of('askPassword')[1]?.ask ?? 0,
      password: 'right',
    });
    await second;
    await waitFor(() => changedInArchives.length === 1, 'item added');
  });

  test('asks for the password of an encrypted destination archive before copying between archives', async () => {
    const made = commander({ [root]: [file('a.zip'), file('secret.zip')] });
    made.archived.set(at('a.zip'), zipped);
    made.archived.set(at('secret.zip'), [
      { ...archiveItem('locked.txt'), encrypted: true },
    ]);
    made.secrets.set(at('secret.zip'), 'right');
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'left',
      name: 'a.zip',
    });
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'right',
      name: 'secret.zip',
    });

    const copying = made.send({
      type: 'transfer',
      tab: '1',
      side: 'left',
      folder: at('a.zip'),
      names: ['top.txt'],
      target: at('secret.zip'),
      move: false,
    });
    await waitFor(
      () => made.page.of('askPassword').length === 1,
      'the password of the destination archive to be asked',
    );
    assert.strictEqual(made.page.of('askPassword')[0]?.name, at('secret.zip'));
    assert.deepStrictEqual(made.changedInArchives, []);

    await made.send({
      type: 'password',
      ask: made.page.of('askPassword')[0]?.ask ?? 0,
    });
    await copying;
    assert.deepStrictEqual(made.changedInArchives, []);
  });

  test('refuses copying a folder symlink into an archive stored inside its real target', async () => {
    const real = path.join(copiesFolder, 'real');
    const link = path.join(copiesFolder, 'linked');
    const zip = path.join(real, 'a.zip');
    fs.mkdirSync(real);
    fs.writeFileSync(zip, 'zip');
    fs.symlinkSync(real, link, 'junction');
    const made = commander(
      {
        [root]: [folder('go')],
        [copiesFolder]: [folder('real'), folder('linked')],
        [real]: [file('a.zip')],
      },
      [],
      undefined,
      undefined,
      process.platform,
    );
    made.archived.set(zip, zipped);
    await made.tool.show(made.page, tab);
    await made.send({
      type: 'goTo',
      tab: '1',
      side: 'left',
      folder: root,
      to: real,
    });
    await made.send({
      type: 'enterArchive',
      tab: '1',
      side: 'left',
      name: 'a.zip',
    });
    await made.send({
      type: 'goTo',
      tab: '1',
      side: 'right',
      folder: root,
      to: copiesFolder,
    });

    await made.send({
      type: 'transfer',
      tab: '1',
      side: 'right',
      folder: copiesFolder,
      names: ['linked'],
      target: zip,
      move: false,
    });

    assert.deepStrictEqual(made.changedInArchives, []);
    assert.deepStrictEqual(made.notices, [
      { level: 'error', message: strings.commander.intoItself(link) },
    ]);
  });

  test('refuses to put a file of an archive over a folder of the same name in another, or a folder over a file, as only one of the two was shown then', async () => {
    const made = commander({ [root]: [file('a.zip'), file('b.zip')] });
    made.archived.set(at('a.zip'), [
      archiveItem('notes'),
      archiveItem('docs/a.txt'),
    ]);
    made.archived.set(at('b.zip'), [
      archiveItem('notes/b.txt'),
      archiveItem('docs'),
    ]);
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    for (const [side, name] of [
      ['left', 'a.zip'],
      ['right', 'b.zip'],
    ] as const) {
      await made.send({ type: 'enterArchive', tab: '1', side, name });
    }
    for (const [index, name] of ['notes', 'docs'].entries()) {
      await made.send({
        type: 'transfer',
        tab: '1',
        side: 'left',
        folder: at('a.zip'),
        names: [name],
        target: at('b.zip'),
        move: true,
        existing: 'replace',
      });
      await waitFor(() => made.notices.length === index + 1, `${name} refused`);
    }
    assert.deepStrictEqual(made.changedInArchives, []);
    assert.deepStrictEqual(made.page.of('askExisting'), []);
    assert.deepStrictEqual(
      made.notices.map((notice) => notice.message),
      [
        strings.commander.otherKindInArchive('notes', true),
        strings.commander.otherKindInArchive('docs', false),
      ],
    );
  });

  test('refuses a file over a folder however deep it is in what is copied, yet copies the rest with Skip, as one that clashed kept all of them back', async () => {
    const made = commander({ [root]: [file('a.zip'), file('b.zip')] });
    made.archived.set(at('a.zip'), [
      archiveItem('docs/x'),
      archiveItem('notes'),
      archiveItem('free.txt'),
    ]);
    made.archived.set(at('b.zip'), [
      archiveItem('docs/x/inner.txt'),
      archiveItem('notes/b.txt'),
    ]);
    made.copies.folder = copiesFolder;
    await made.tool.show(made.page, tab);
    for (const [side, name] of [
      ['left', 'a.zip'],
      ['right', 'b.zip'],
    ] as const) {
      await made.send({ type: 'enterArchive', tab: '1', side, name });
    }
    const transfer = (
      names: readonly string[],
      existing?: 'replace' | 'skip',
    ) =>
      made.send({
        type: 'transfer',
        tab: '1',
        side: 'left',
        folder: at('a.zip'),
        names,
        target: at('b.zip'),
        move: false,
        ...(existing !== undefined && { existing }),
      });
    await transfer(['docs'], 'replace');
    await waitFor(() => made.notices.length === 1, 'the file in it refused');
    assert.deepStrictEqual(
      made.notices.map((notice) => notice.message),
      [strings.commander.otherKindInArchive('docs/x', true)],
    );
    assert.deepStrictEqual(made.changedInArchives, []);

    await transfer(['notes', 'free.txt']);
    await waitFor(
      () => made.page.of('askExisting').length === 1,
      'the question of what to do',
    );
    await transfer(['notes', 'free.txt'], 'skip');
    await waitFor(
      () => made.changedInArchives.length > 0,
      'the rest to be copied',
    );
    assert.strictEqual(made.notices.length, 1);
  });

  test.runIf(process.platform === 'win32')(
    'opens no menu of Windows on the empty space of a folder whose name Windows trims, as it was that of another folder',
    async () => {
      const trimmed = at('notes.');
      const made = commander(
        { [root]: [folder('notes.')], [trimmed]: [] },
        [],
        undefined,
        undefined,
        'win32',
      );
      await made.tool.show(made.page, tab);
      await made.send({
        type: 'goTo',
        tab: '1',
        side: 'left',
        folder: root,
        to: trimmed,
      });
      await made.send({
        type: 'shellMenu',
        tab: '1',
        side: 'left',
        folder: trimmed,
        names: [],
        x: 1,
        y: 2,
      });
      assert.deepStrictEqual(made.menus, []);
      assert.deepStrictEqual(made.notices, [
        { level: 'error', message: strings.commander.menuTrims(trimmed) },
      ]);
    },
  );
});
