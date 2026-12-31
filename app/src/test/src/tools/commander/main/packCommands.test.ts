import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { suite, test, vi } from 'vitest';
import { strings } from '../../../../../lib/shared/strings';
import { FakeStore } from '../../../../helpers/fakeStore';
import { waitFor } from '../../../../helpers/fixtures';
import { commander, tab, forged } from './commanderFixtures';
import { root, at, folder, file } from './entryFixtures';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

suite('Commander tool', () => {
  test('packs the items a side lists into the archive asked for, shown in the dialog of copies as packing, and nothing of items it does not list, nor an archive of a name no folder can hold, into one of the items, nor with a password a zip cannot hold', async () => {
    const { tool, page, send, packed, notices } = commander({
      [root]: [file('a.txt'), folder('docs')],
    });
    await tool.show(page, tab);
    const archive = path.join(root, 'out', 'photos.zip');
    const pack = (extra: Record<string, unknown> = {}) =>
      send(
        forged(
          JSON.stringify({
            type: 'pack',
            tab: '1',
            side: 'right',
            folder: root,
            names: ['a.txt', 'docs'],
            archive,
            format: 'zip',
            level: 'normal',
            ...extra,
          }),
        ),
      );

    await pack({
      format: '7z',
      level: 'ultra',
      password: 'pässwörd',
      encryptNames: true,
      volumeBytes: 1_048_576,
      test: true,
    });
    await waitFor(() => packed.length === 1, 'the pack to start');
    assert.deepStrictEqual(
      page.of('transfer').find((message) => message.view?.archiveJob === 'pack')
        ?.view,
      {
        id: 1,
        move: false,
        archiveJob: 'pack',
        items: 2,
        target: archive,
        stopping: false,
      },
    );
    for (const wrong of [
      { names: ['missing.txt'] },
      { names: [] },
      { archive: 'photos.zip' },
      { archive: `${root}${path.sep}..` },
      { archive: at('docs', 'inside.zip') },
      { archive: '\\\\attacker.example\\share\\loot.zip' },
      { archive: '//attacker.example/share/loot.zip' },
      { archive: '\\\\.\\C:\\loot.zip' },
      { archive: '\\\\?\\C:\\loot.zip' },
      { archive: `${root}bad\0dir${path.sep}loot.zip` },
      ...(process.platform === 'win32'
        ? [{ archive: '\\Windows\\loot.zip' }, { archive: 'C:loot.zip' }]
        : []),
      { format: 'rar' },
      { level: 'best' },
      { password: 'pässwörd' },
      { password: '' },
      { volumeBytes: 1000 },
      { zipCipher: 'rot13' },
      { test: 'yes' },
    ]) {
      await pack(wrong);
    }

    assert.deepStrictEqual(packed, [
      {
        folder: root,
        items: ['a.txt', 'docs'],
        archive,
        format: '7z',
        level: 'ultra',
        password: 'pässwörd',
        encryptNames: true,
        volumeBytes: 1_048_576,
        test: true,
        replace: false,
      },
    ]);
    assert.deepStrictEqual(notices, [
      { level: 'error', message: strings.commander.intoItself(at('docs')) },
    ]);

    if (process.platform === 'win32') {
      const trustedShare = '\\\\nas.example\\work';
      const trustedState = new FakeStore();
      trustedState.values.set('sides', {
        '1': { left: trustedShare, right: root },
      });
      const realpath = vi
        .spyOn(fs.promises, 'realpath')
        .mockRejectedValue(
          Object.assign(new Error('missing'), { code: 'ENOENT' }),
        );
      try {
        const withShare = commander(
          {
            [root]: [file('a.txt')],
            [trustedShare]: [],
          },
          [],
          undefined,
          trustedState,
          'win32',
        );
        await withShare.tool.show(withShare.page, tab);
        const trustedArchive = `${trustedShare}\\out.zip`;
        await withShare.send({
          type: 'pack',
          tab: '1',
          side: 'right',
          folder: root,
          names: ['a.txt'],
          archive: '\\\\other.example\\share\\loot.zip',
          format: 'zip',
          level: 'normal',
          replace: true,
        });
        await withShare.send({
          type: 'pack',
          tab: '1',
          side: 'right',
          folder: root,
          names: ['a.txt'],
          archive: trustedArchive,
          format: 'zip',
          level: 'normal',
          replace: true,
        });
        await waitFor(
          () => withShare.packed.length === 1,
          'the pack to the open share to start',
        );
        assert.deepStrictEqual(
          withShare.packed.map((plan) => plan.archive),
          [trustedArchive],
        );
      } finally {
        realpath.mockRestore();
      }
    }
  });
  test('packs over an archive there already, or its first volume, only when the dialog said it replaces it, saying so otherwise', async () => {
    const { tool, page, send, packed, notices } = commander({
      [root]: [file('a.txt')],
    });
    await tool.show(page, tab);
    const there = tempFolder('packed-there');
    try {
      fs.writeFileSync(path.join(there, 'photos.zip'), 'old');
      fs.writeFileSync(path.join(there, 'parts.7z.001'), 'old');
      fs.writeFileSync(path.join(there, 'tail.zip.002'), 'old2');
      const pack = (archive: string, extra: Record<string, unknown> = {}) =>
        send({
          type: 'pack',
          tab: '1',
          side: 'right',
          folder: root,
          names: ['a.txt'],
          archive: path.join(there, archive),
          format: archive.endsWith('.7z') ? '7z' : 'zip',
          level: 'normal',
          ...extra,
        });

      await pack('photos.zip');
      await pack('parts.7z', { volumeBytes: 1_048_576 });
      await pack('tail.zip', { volumeBytes: 1_048_576 });
      await pack('photos.zip', { replace: true });
      await waitFor(() => packed.length === 1, 'the pack to start');

      assert.deepStrictEqual(
        packed.map((plan) => path.basename(plan.archive)),
        ['photos.zip'],
      );
      assert.deepStrictEqual(notices, [
        {
          level: 'error',
          message: strings.commander.archiveThereKept(
            path.join(there, 'photos.zip'),
          ),
        },
        {
          level: 'error',
          message: strings.commander.archiveThereKept(
            path.join(there, 'parts.7z'),
          ),
        },
        {
          level: 'error',
          message: strings.commander.archiveThereKept(
            path.join(there, 'tail.zip'),
          ),
        },
      ]);
    } finally {
      removeFolder(there);
    }
  });

  test('refuses packing into a symlink resolving inside a packed folder or over a volume included in the items', async () => {
    const base = tempFolder('pack-into-itself');
    try {
      const real = path.join(base, 'docs');
      const link = path.join(base, 'alias');
      fs.mkdirSync(real);
      fs.writeFileSync(path.join(base, 'parts.7z.001'), 'vol');
      fs.symlinkSync(real, link, 'junction');
      const { tool, page, send, packed, notices } = commander(
        {
          [root]: [],
          [base]: [folder('docs'), file('parts.7z.001')],
        },
        [],
        undefined,
        undefined,
        process.platform,
      );
      await tool.show(page, tab);
      await send({
        type: 'goTo',
        tab: '1',
        side: 'right',
        folder: root,
        to: base,
      });

      await send({
        type: 'pack',
        tab: '1',
        side: 'right',
        folder: base,
        names: ['docs'],
        archive: path.join(link, 'sub', 'out.zip'),
        format: 'zip',
        level: 'normal',
      });
      await send({
        type: 'pack',
        tab: '1',
        side: 'right',
        folder: base,
        names: ['parts.7z.001'],
        archive: path.join(base, 'parts.7z'),
        format: '7z',
        level: 'normal',
        volumeBytes: 1_048_576,
        replace: true,
      });

      assert.deepStrictEqual(packed, []);
      assert.deepStrictEqual(notices, [
        { level: 'error', message: strings.commander.intoItself(real) },
        {
          level: 'error',
          message: strings.commander.intoItself(
            path.join(base, 'parts.7z.001'),
          ),
        },
      ]);
    } finally {
      removeFolder(base);
    }
  });
  test('tests the archives a side lists one after another in the dialog of copies, asking the password of one encrypted, saying which failed and why or that they passed, and nothing of folders or items not listed', async () => {
    const { tool, page, send, tested, archiveTests, secrets, notices } =
      commander({
        [root]: [file('a.zip'), file('b.7z'), file('c.zip'), folder('dir')],
      });
    archiveTests.set(at('c.zip'), 'CRC Failed : x.txt');
    archiveTests.set(at('b.7z'), 'locked');
    secrets.set(at('b.7z'), 'right');
    await tool.show(page, tab);
    const testing = (names: string[]) =>
      send({
        type: 'testArchives',
        tab: '1',
        side: 'right',
        folder: root,
        names,
      });

    await testing(['missing.zip']);
    await testing(['dir']);
    await testing(['a.zip', 'b.7z', 'c.zip', 'dir']);
    await waitFor(
      () => page.of('askPassword').length === 1,
      'the password of b.7z to be asked',
    );
    await send({
      type: 'password',
      ask: page.of('askPassword')[0]?.ask ?? 0,
      password: 'right',
    });
    await waitFor(() => notices.length === 1, 'the tests to end');
    await testing(['a.zip']);
    await waitFor(() => notices.length === 2, 'the test of a.zip to end');

    assert.deepStrictEqual(tested, [
      at('a.zip'),
      at('b.7z'),
      at('b.7z'),
      at('c.zip'),
      at('a.zip'),
    ]);
    assert.deepStrictEqual(
      page.of('transfer').find((message) => message.view?.archiveJob === 'test')
        ?.view,
      {
        id: 1,
        move: false,
        archiveJob: 'test',
        items: 3,
        target: root,
        stopping: false,
      },
    );
    assert.deepStrictEqual(notices, [
      {
        level: 'error',
        message: strings.commander.testFailed(
          at('c.zip'),
          'CRC Failed : x.txt',
        ),
      },
      {
        level: 'info',
        message: strings.commander.testPassed(
          strings.commander.oneItem(at('a.zip')),
        ),
      },
    ]);

    archiveTests.set(at('a.zip'), 'locked');
    secrets.set(at('a.zip'), 'secret');
    await testing(['a.zip']);
    await waitFor(
      () => page.of('askPassword').length === 2,
      'the password of a.zip asked before stopping',
    );
    const jobId =
      page
        .of('transfer')
        .findLast((message) => message.view?.archiveJob === 'test')?.view?.id ??
      0;
    await send({ type: 'stopTransfer', transfer: jobId });
    await waitFor(
      () => page.of('transfer').at(-1)?.view === undefined,
      'stopped archive test cleared transfer dialog without hanging',
    );
    assert.strictEqual(page.of('cancelPassword').length, 1);
    assert.strictEqual(notices.length, 2);
  });

  test('aborts pack when the pane navigates during async validation awaits instead of packing from the navigated folder', async () => {
    const other = path.join(root, 'other');
    const { tool, page, send, packed } = commander({
      [root]: [file('a.txt'), folder('other')],
      [other]: [file('a.txt')],
    });
    await tool.show(page, tab);
    const gate = Promise.withResolvers<void>();
    const started = Promise.withResolvers<void>();
    const realRealpath = fs.promises.realpath.bind(fs.promises);
    const spy = vi
      .spyOn(fs.promises, 'realpath')
      .mockImplementation(async (p) => {
        if (String(p) === at('a.txt')) {
          started.resolve();
          await gate.promise;
        }
        return realRealpath(p);
      });
    try {
      const packing = send({
        type: 'pack',
        tab: '1',
        side: 'right',
        folder: root,
        names: ['a.txt'],
        archive: path.join(root, 'out.zip'),
        format: 'zip',
        level: 'normal',
        replace: true,
      });
      await started.promise;
      await send({ type: 'open', tab: '1', side: 'right', name: 'other' });
      gate.resolve();
      await packing;
      assert.deepStrictEqual(packed, []);
    } finally {
      spy.mockRestore();
    }
  });
});
