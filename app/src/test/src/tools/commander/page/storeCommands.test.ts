import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { createCommanderStore } from '../../../../../tools/commander/page/store';
import { emptyView } from '../../../../../tools/commander/page/view';
import { noop } from '../../../../helpers/fixtures';
import { left, shown, listing } from './storeFixtures';
import { noAccessShown } from '../../../../../tools/commander/page/received';
import type { CommanderToHost } from '../../../../../tools/commander/shared/protocol';

const askedAbout = (tab: string, folder: string) =>
  ({
    type: 'noAccess',
    tab,
    side: 'right',
    folder,
    asAdministrator: false,
  }) as const;

suite('Commander store', () => {
  test('asks before deleting, deleting once confirmed and nothing once cancelled', () => {
    const { posted, store } = shown();
    store.getState().askDelete('left', ['a'], true);
    assert.deepStrictEqual(store.getState().deleting, {
      tab: '1',
      side: 'left',
      folder: left.folder,
      names: ['a'],
      permanently: true,
    });
    store.getState().cancelDelete();
    assert.strictEqual(store.getState().deleting, undefined);
    store.getState().askDelete('left', ['b'], false);
    store.getState().confirmDelete();
    assert.strictEqual(store.getState().deleting, undefined);
    assert.deepStrictEqual(posted, [
      {
        type: 'delete',
        tab: '1',
        side: 'left',
        folder: left.folder,
        names: ['b'],
        permanently: false,
      },
    ]);
  });

  test('asks to delete permanently what is to go to the Recycle Bin of a drive whose Recycle Bin is turned off, deleting it permanently once confirmed, as moving it there failed', () => {
    const { posted, store } = shown();
    store.getState().receive({ ...listing('D:\\photos'), binOff: true });
    store.getState().askDelete('left', ['a'], false);
    assert.deepStrictEqual(store.getState().deleting, {
      tab: '1',
      side: 'left',
      folder: 'D:\\photos',
      names: ['a'],
      permanently: true,
      binOff: true,
    });
    store.getState().confirmDelete();
    store.getState().askDelete('left', ['b'], true);
    assert.strictEqual(store.getState().deleting?.binOff, undefined);
    store.getState().receive(listing('C:\\photos'));
    store.getState().askDelete('left', ['c'], false);
    assert.strictEqual(store.getState().deleting?.permanently, false);
    assert.deepStrictEqual(posted, [
      {
        type: 'delete',
        tab: '1',
        side: 'left',
        folder: 'D:\\photos',
        names: ['a'],
        permanently: true,
      },
    ]);
  });

  test('drops the question to delete once the side shows another folder or another tab is shown, as the files it names belong to the folder they were seen in', () => {
    const { posted, store } = shown();
    store.getState().askDelete('left', ['a'], true);
    store.getState().receive(listing(left.folder));
    assert.strictEqual(store.getState().deleting?.folder, left.folder);
    store.getState().receive(listing(`${left.folder}/sub`));
    assert.strictEqual(store.getState().deleting, undefined);
    store.getState().askDelete('left', ['b'], true);
    store.getState().receive({ type: 'show', tab: '2' });
    assert.strictEqual(store.getState().deleting, undefined);
    store.getState().confirmDelete();
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'delete'),
      [],
    );
  });

  test('asks before copying or moving into the folder of the other side, sending it once confirmed and nothing once cancelled, nor while the other side shows no folder', () => {
    const { posted, store } = shown();
    store.getState().askTransfer('left', ['a'], false);
    assert.strictEqual(store.getState().transferring, undefined);

    store.getState().receive({ ...listing('D:\\photos'), side: 'right' });
    store.getState().askTransfer('left', ['a'], true);
    assert.deepStrictEqual(store.getState().transferring, {
      tab: '1',
      side: 'left',
      folder: left.folder,
      names: ['a'],
      target: 'D:\\photos',
      move: true,
    });
    store.getState().cancelTransfer();
    assert.strictEqual(store.getState().transferring, undefined);
    store.getState().askTransfer('left', ['b', 'c'], false);
    store.getState().confirmTransfer();
    assert.strictEqual(store.getState().transferring, undefined);
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'transfer'),
      [
        {
          type: 'transfer',
          tab: '1',
          side: 'left',
          folder: left.folder,
          names: ['b', 'c'],
          target: 'D:\\photos',
          move: false,
        },
      ],
    );
  });

  test('drops the question to copy once either side shows another folder, as it names the items seen and the folder they would go to', () => {
    const { posted, store } = shown();
    store.getState().receive({ ...listing('D:\\photos'), side: 'right' });
    store.getState().askTransfer('left', ['a'], false);
    store.getState().receive({ ...listing('D:\\other'), side: 'right' });
    assert.strictEqual(store.getState().transferring, undefined);
    store.getState().askTransfer('left', ['a'], false);
    store.getState().receive(listing(`${left.folder}/sub`));
    assert.strictEqual(store.getState().transferring, undefined);
    store.getState().confirmTransfer();
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'transfer'),
      [],
    );
  });

  test('shows the copy or move the main process shows, sending on an answer to what it asks, a stop and the closing of its dialog for it', () => {
    const { posted, store } = shown();
    const view = {
      id: 3,
      move: false,
      items: 2,
      target: 'D:\\photos',
      clash: {
        name: 'a.jpg',
        source: { size: 1, modified: 2 },
        target: { size: 3, modified: 4 },
        keptAs: 'a (2).jpg',
        asked: 5,
      },
      stopping: false,
    };
    store.getState().receive({ type: 'transfer', view });
    assert.deepStrictEqual(store.getState().transfer, view);

    store.getState().answerClash('keepBoth', true);
    store.getState().stopTransfer();
    store.getState().hideTransfer();
    store.getState().receive({ type: 'transfer', view: undefined });
    store.getState().stopTransfer();

    assert.strictEqual(store.getState().transfer, undefined);
    assert.deepStrictEqual(posted, [
      {
        type: 'answerClash',
        transfer: 3,
        asked: 5,
        answer: 'keepBoth',
        all: true,
      },
      { type: 'stopTransfer', transfer: 3 },
      { type: 'hideTransfer', transfer: 3 },
    ]);
  });

  test('puts items of a side on the clipboard, drags them and pastes into the folder of a side, for the tab shown', () => {
    const { posted, store } = shown();
    store.getState().copyToClipboard('left', ['a', 'b']);
    store.getState().paste('left');
    store.getState().paste('right');
    store.getState().drag('left', ['c']);
    assert.deepStrictEqual(posted, [
      {
        type: 'copyToClipboard',
        tab: '1',
        side: 'left',
        folder: left.folder,
        names: ['a', 'b'],
      },
      { type: 'paste', tab: '1', side: 'left', folder: left.folder },
      {
        type: 'drag',
        tab: '1',
        side: 'left',
        folder: left.folder,
        names: ['c'],
      },
    ]);
  });

  test('hands files dropped on a side over with the folder they go into and whether to move them, for the tab shown', () => {
    const dropped: { files: readonly File[]; message: unknown }[] = [];
    const store = createCommanderStore(
      noop,
      { view: { ...emptyView, tab: '1', panes: { left, right: undefined } } },
      undefined,
      (files, message) => dropped.push({ files, message }),
    );
    const files = [new File(['a'], 'a.txt')];
    store.getState().dropOn('left', files, 'docs', true);
    store.getState().dropOn('left', files, undefined, false);
    store.getState().dropOn('right', files, undefined, false);
    assert.deepStrictEqual(dropped, [
      {
        files,
        message: {
          type: 'drop',
          tab: '1',
          side: 'left',
          folder: left.folder,
          into: 'docs',
          move: true,
        },
      },
      {
        files,
        message: {
          type: 'drop',
          tab: '1',
          side: 'left',
          folder: left.folder,
          move: false,
        },
      },
    ]);
  });

  test('asks for the name of a new folder for the folder of a side, making it once named and nothing once cancelled, and drops the question once the side shows another folder', () => {
    const { posted, store } = shown();
    store.getState().askNewFolder('left');
    assert.deepStrictEqual(store.getState().makingFolder, {
      tab: '1',
      side: 'left',
      folder: left.folder,
    });
    store.getState().cancelNewFolder();
    assert.strictEqual(store.getState().makingFolder, undefined);
    store.getState().askNewFolder('left');
    store.getState().makeFolder('photos');
    assert.strictEqual(store.getState().makingFolder, undefined);
    store.getState().askNewFolder('left');
    store.getState().receive(listing(`${left.folder}/sub`));
    assert.strictEqual(store.getState().makingFolder, undefined);
    store.getState().makeFolder('late');

    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'newFolder'),
      [
        {
          type: 'newFolder',
          tab: '1',
          side: 'left',
          folder: left.folder,
          name: 'photos',
        },
      ],
    );
  });

  test('asks for the new name of a file or folder of a side, renaming it once named, and nothing once cancelled, given its own name or once the side shows another folder', () => {
    const { posted, store } = shown();
    const actions = store.getState();
    actions.askRename('left', 'a.txt');
    assert.deepStrictEqual(store.getState().renaming, {
      tab: '1',
      side: 'left',
      folder: left.folder,
      name: 'a.txt',
    });
    actions.cancelRename();
    assert.strictEqual(store.getState().renaming, undefined);
    actions.askRename('left', 'a.txt');
    actions.rename('a.txt');
    assert.strictEqual(store.getState().renaming, undefined);
    actions.askRename('left', 'a.txt');
    actions.rename('b.txt');
    actions.askRename('left', 'a.txt');
    store.getState().receive(listing(`${left.folder}/sub`));
    assert.strictEqual(store.getState().renaming, undefined);
    actions.rename('late');

    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'rename'),
      [
        {
          type: 'rename',
          tab: '1',
          side: 'left',
          folder: left.folder,
          name: 'a.txt',
          to: 'b.txt',
        },
      ],
    );
  });

  test('asks for the name to copy a file or folder of a side under into the folder of the other side, copying it once named, and nothing once cancelled or the other side shows another folder', () => {
    const posted: CommanderToHost[] = [];
    const right = { ...left, folder: 'D:\\photos' };
    const store = createCommanderStore((message) => posted.push(message), {
      view: { ...emptyView, tab: '1', panes: { left, right } },
    });
    const actions = store.getState();
    actions.askCopyAs('left', 'a.txt');
    assert.deepStrictEqual(store.getState().copyingAs, {
      tab: '1',
      side: 'left',
      folder: left.folder,
      name: 'a.txt',
      target: right.folder,
    });
    actions.cancelCopyAs();
    assert.strictEqual(store.getState().copyingAs, undefined);
    actions.askCopyAs('left', 'a.txt');
    actions.copyAs('a copy.txt');
    assert.strictEqual(store.getState().copyingAs, undefined);
    actions.askCopyAs('left', 'a.txt');
    store.getState().receive({ ...listing('D:\\other'), side: 'right' });
    assert.strictEqual(store.getState().copyingAs, undefined);
    actions.copyAs('late');

    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'copyAs'),
      [
        {
          type: 'copyAs',
          tab: '1',
          side: 'left',
          folder: left.folder,
          name: 'a.txt',
          target: right.folder,
          to: 'a copy.txt',
        },
      ],
    );
  });

  test('asks for the path to go to on a side, from the folder it shows, going there once told, and nowhere once cancelled or the side shows another folder', () => {
    const { posted, store } = shown();
    const actions = store.getState();
    actions.askGoTo('left');
    assert.deepStrictEqual(store.getState().goingTo, {
      tab: '1',
      side: 'left',
      folder: left.folder,
    });
    actions.cancelGoTo();
    assert.strictEqual(store.getState().goingTo, undefined);
    actions.askGoTo('left');
    actions.goTo('D:\\Work');
    assert.strictEqual(store.getState().goingTo, undefined);
    actions.askGoTo('left');
    store.getState().receive(listing(`${left.folder}/sub`));
    assert.strictEqual(store.getState().goingTo, undefined);
    actions.goTo('late');

    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'goTo'),
      [
        {
          type: 'goTo',
          tab: '1',
          side: 'left',
          folder: left.folder,
          to: 'D:\\Work',
        },
      ],
    );
  });

  test('asks how to pack the items of a side into the folder of the other side, its own while the other is in an archive, packing them once told and remembering the choices but no password, and nothing once cancelled or the side shows another folder', () => {
    const { posted, store } = shown();
    const actions = store.getState();
    actions.askPack('left', ['a.txt']);
    const { form, ...asked } = store.getState().packing ?? {};
    assert.deepStrictEqual(asked, {
      tab: '1',
      side: 'left',
      folder: left.folder,
      names: ['a.txt'],
      target: left.folder,
      fresh: true,
    });
    assert.deepStrictEqual(
      {
        format: form?.format,
        password: form?.password,
        testing: form?.testing,
      },
      { format: 'zip', password: '', testing: true },
    );
    assert.match(form?.archive ?? '', /a\.zip$/);
    store.getState().receive({ ...listing('D:\\backup'), side: 'right' });
    actions.askPack('left', ['a.txt', 'docs']);
    assert.strictEqual(store.getState().packing?.target, 'D:\\backup');
    actions.pack({
      archive: 'D:\\backup\\code.7z',
      format: '7z',
      level: 'ultra',
      password: 'secret',
      encryptNames: true,
      volume: '700 MB',
      volumeBytes: 734_003_200,
      test: false,
    });
    assert.strictEqual(store.getState().packing, undefined);
    assert.deepStrictEqual(store.getState().packChoices, {
      format: '7z',
      level: 'ultra',
      zipCipher: 'aes256',
      volume: '700 MB',
      test: false,
    });
    actions.askPack('left', ['a.txt']);
    actions.cancelPack();
    actions.askPack('left', ['a.txt']);
    store.getState().receive(listing(`${left.folder}\\sub`));
    assert.strictEqual(store.getState().packing, undefined);
    store.getState().receive({
      ...listing('D:\\a.zip'),
      side: 'right',
      archive: 'D:\\a.zip',
    });
    store.getState().receive(listing(left.folder));
    actions.askPack('left', ['a.txt']);
    assert.strictEqual(store.getState().packing?.target, left.folder);

    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'pack'),
      [
        {
          type: 'pack',
          tab: '1',
          side: 'left',
          folder: left.folder,
          names: ['a.txt', 'docs'],
          archive: 'D:\\backup\\code.7z',
          format: '7z',
          level: 'ultra',
          password: 'secret',
          encryptNames: true,
          volumeBytes: 734_003_200,
          test: false,
        },
      ],
    );
  });

  test('asks whether to put a copy changed since it was taken out of its archive back into it, sending the answer to that question alone', () => {
    const { posted, store } = shown();
    store.getState().receive({
      type: 'askUpdate',
      ask: 2,
      name: 'docs\\readme.md',
      archive: 'a.zip',
    });
    assert.deepStrictEqual(store.getState().askingUpdate, {
      ask: 2,
      name: 'docs\\readme.md',
      archive: 'a.zip',
    });
    store.getState().answerUpdate(true);
    store.getState().answerUpdate(false);

    assert.strictEqual(store.getState().askingUpdate, undefined);
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'updateArchive'),
      [{ type: 'updateArchive', ask: 2, update: true }],
    );
  });

  test('tests the archives named in the folder of a side on disk, and none inside an archive', () => {
    const { posted, store } = shown();
    store.getState().testArchives('left', ['a.zip', 'b.7z']);
    store.getState().receive({ ...listing('C:\\x.zip'), archive: 'C:\\x.zip' });
    store.getState().testArchives('left', ['inner.zip']);
    assert.deepStrictEqual(
      posted.filter((message) => message.type === 'testArchives'),
      [
        {
          type: 'testArchives',
          tab: '1',
          side: 'left',
          folder: left.folder,
          names: ['a.zip', 'b.7z'],
        },
      ],
    );
  });

  test('reads a folder it may not as administrator once asked, forgetting the question either way', () => {
    const { posted, store } = shown();
    const noAccess = {
      type: 'noAccess',
      tab: '1',
      side: 'left',
      folder: 'C:\\x',
      asAdministrator: true,
    } as const;
    store.getState().receive(noAccess);
    store.getState().closeNoAccess();
    assert.strictEqual(noAccessShown(store.getState()), undefined);
    store.getState().receive(noAccess);
    store.getState().elevate();
    assert.strictEqual(noAccessShown(store.getState()), undefined);
    assert.deepStrictEqual(posted, [
      { type: 'elevate', tab: '1', side: 'left' },
    ]);
  });

  test('keeps the question about a folder it may not read of each tab, the question of another tab leaving it as it was, and forgets it once its tab closes', () => {
    const { store } = shown();
    store.getState().receive(askedAbout('1', 'C:\\one'));
    store.getState().receive({ type: 'show', tab: '2' });
    store.getState().receive(askedAbout('2', 'C:\\two'));
    store.getState().closeNoAccess();
    store.getState().receive({ type: 'show', tab: '1' });
    assert.strictEqual(noAccessShown(store.getState())?.folder, 'C:\\one');
    store.getState().receive({ type: 'show', tab: '2' });
    assert.strictEqual(noAccessShown(store.getState()), undefined);
    store.getState().receive({ type: 'closed', tab: '1' });
    store.getState().receive({ type: 'show', tab: '1' });
    assert.strictEqual(noAccessShown(store.getState()), undefined);
  });

  test('asks about a folder it may not read in the tab it was opened in alone, keeping the question there while another tab is shown, and reads it as administrator for that tab', () => {
    const { posted, store } = shown();
    store.getState().receive({
      type: 'noAccess',
      tab: '1',
      side: 'right',
      folder: 'C:\\x',
      asAdministrator: true,
    });
    store.getState().receive({ type: 'show', tab: '2' });
    assert.strictEqual(noAccessShown(store.getState()), undefined);
    store.getState().receive({ type: 'show', tab: '1' });
    assert.strictEqual(noAccessShown(store.getState())?.folder, 'C:\\x');
    store.getState().elevate();
    assert.deepStrictEqual(
      posted.filter(({ type }) => type === 'elevate'),
      [{ type: 'elevate', tab: '1', side: 'right' }],
    );
  });
  test('asks to compare no files when no two files are marked or selected, so the app says how to pick them rather than doing nothing', () => {
    const { posted, store } = shown();
    store.getState().compare();
    assert.deepStrictEqual(posted, [{ type: 'compare', tab: '1', files: [] }]);
  });

  test('applies the messages of the main process to its view through the view reducer, keeping the drives and a folder it may not read', () => {
    const store = createCommanderStore(noop);
    const { receive } = store.getState();
    receive({ type: 'show', tab: '1' });
    receive({ type: 'drives', drives: ['C:', 'D:'] });
    receive({
      type: 'noAccess',
      tab: '1',
      side: 'left',
      folder: 'C:\\System Volume Information',
      asAdministrator: true,
    });
    const state = store.getState();
    assert.strictEqual(state.view.tab, '1');
    assert.deepStrictEqual(state.drives, ['C:', 'D:']);
    assert.deepStrictEqual(noAccessShown(state), {
      tab: '1',
      side: 'left',
      folder: 'C:\\System Volume Information',
      asAdministrator: true,
    });
  });

  test('prunes search descendants in delete, transfer, and pack confirmation dialogs without false archive clashes', () => {
    const posted: CommanderToHost[] = [];
    const photosEntry = {
      name: 'photos',
      folder: true,
      link: false,
      hidden: false,
      size: 0,
      modified: 0,
    };
    const linkedEntry = {
      name: 'Linked',
      folder: true,
      link: true,
      hidden: false,
      size: 0,
      modified: 0,
    };
    const dogEntry = {
      name: 'dog.jpg',
      folder: false,
      link: false,
      hidden: false,
      size: 10,
      modified: 0,
    };
    const keepEntry = {
      name: 'keep.jpg',
      folder: false,
      link: false,
      hidden: false,
      size: 10,
      modified: 0,
    };
    const store = createCommanderStore((message) => posted.push(message), {
      view: {
        ...emptyView,
        platform: 'win32',
        tab: '1',
        panes: {
          left: {
            ...left,
            folder: 'C:\\Downloads',
            search: {
              walk: 1,
              shown: undefined,
              progress: {
                reading: false,
                stopped: false,
                folders: 2,
                failed: 0,
                matched: 4,
                skippedOnline: 0,
              },
            },
            rows: [
              {
                key: 'photos',
                entry: photosEntry,
                base: 'photos',
                extension: '',
                repository: false,
              },
              {
                key: 'photos\\2024\\dog.jpg',
                entry: dogEntry,
                base: 'dog',
                extension: 'jpg',
                repository: false,
              },
              {
                key: 'Linked',
                entry: linkedEntry,
                base: 'Linked',
                extension: '',
                repository: false,
              },
              {
                key: 'linked\\keep.jpg',
                entry: keepEntry,
                base: 'keep',
                extension: 'jpg',
                repository: false,
              },
            ],
          },
          right: {
            ...left,
            folder: 'C:\\dest.zip',
            archive: 'C:\\dest.zip',
            entries: [dogEntry],
          },
        },
      },
    });

    const selected = ['photos\\2024\\dog.jpg', 'photos'];
    store.getState().askTransfer('left', selected, false);
    assert.deepStrictEqual(store.getState().transferring, {
      tab: '1',
      side: 'left',
      folder: 'C:\\Downloads',
      names: ['photos'],
      target: 'C:\\dest.zip',
      move: false,
    });
    store.getState().confirmTransfer();
    assert.deepStrictEqual(posted.at(-1), {
      type: 'transfer',
      tab: '1',
      side: 'left',
      folder: 'C:\\Downloads',
      names: ['photos'],
      target: 'C:\\dest.zip',
      move: false,
    });

    store
      .getState()
      .askDelete('left', [...selected, 'Linked', 'linked\\keep.jpg'], false);
    assert.deepStrictEqual(store.getState().deleting?.names, [
      'photos',
      'Linked',
      'linked\\keep.jpg',
    ]);
    store.getState().cancelDelete();

    store.setState((state) => ({
      view: {
        ...state.view,
        panes: {
          ...state.view.panes,
          right: { ...left, folder: 'D:\\out' },
        },
      },
    }));
    store.getState().askPack('left', selected);
    assert.deepStrictEqual(store.getState().packing?.names, ['photos']);
    assert.strictEqual(
      store.getState().packing?.form?.archive,
      'D:\\out\\photos.zip',
    );
  });
});
