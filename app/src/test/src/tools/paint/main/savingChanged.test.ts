import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { KeptBeside, ReadOnlyFile } from '../../../../../lib/main/fileSaving';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import { harness } from './paintToolFixtures';

const png = (...more: readonly number[]) =>
  new Uint8Array([137, 80, 78, 71, 13, 10, 26, 10, ...more]);

const box = {
  id: 'b1',
  type: 'box' as const,
  color: '#ff0000',
  borderWidth: 2,
  x: 1,
  y: 1,
  width: 10,
  height: 10,
  text: '',
  font: 'sans' as const,
  fontSizeEm: 2,
};

const file = path.resolve('/photos/a.png');

async function opened(base = png(1), at = file) {
  const h = harness();
  h.disk.set(at, base);
  await h.tool.open(h.page, [at]);
  const tab = h.tabs()[0];
  assert.ok(tab !== undefined);
  await h.tool.image(new URL(`app://app/painted-image?tab=${tab.id}&v=0`));
  const draw = (revision: number, objects = [box]) =>
    h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tab.id,
      objects,
      revision,
    });
  const save = (bytes: Uint8Array | undefined, revision: number, more = {}) =>
    h.tool.receive(h.page, {
      type: 'save',
      tab: tab.id,
      ...(bytes !== undefined && { bytes }),
      revision,
      ...more,
    });
  const asked = () =>
    h.sent.filter((message) => message.type === 'askChangedOnDisk').length;
  const said = () => h.notices.map(({ message }) => plainOf(message));
  return { ...h, tab, draw, save, asked, said };
}

const jpeg = (...more: readonly number[]) =>
  new Uint8Array([0xff, 0xd8, 0xff, ...more]);

suite('Saving a painting whose file changed', () => {
  test('shows a file changed while its tab was in the background anew, as the next save wrote the old picture over it', async () => {
    const { tool, page, tab, disk, draw, save, sent, asked } = await opened();
    await draw(1);
    await save(png(2, 2), 1);
    assert.deepStrictEqual(disk.get(file), png(2, 2));
    tool.hide(page);
    disk.set(file, png(3, 3, 3));
    sent.length = 0;
    await tool.show(page, tab);
    const painting = sent.findLast((message) => message.type === 'painting');
    assert.deepStrictEqual(painting?.objects, []);
    assert.strictEqual(painting?.size, png(3, 3, 3).byteLength);
    await draw(1);
    await save(png(4), 1);
    assert.strictEqual(asked(), 0);
    assert.deepStrictEqual(disk.get(file), png(4));
  });

  test('tells of a file changed in the background while it has unsaved edits, keeps them, and asks before it saves over the file', async () => {
    const { tool, page, tab, disk, draw, save, sent, asked, said } =
      await opened();
    await draw(1);
    tool.hide(page);
    disk.set(file, png(3, 3, 3));
    await tool.show(page, tab);
    assert.deepStrictEqual(said(), [
      plainOf(strings.editor.changedOutside(file)),
    ]);
    const painting = sent.findLast((message) => message.type === 'painting');
    assert.deepStrictEqual(painting?.objects, [box]);

    await save(png(4), 1);
    assert.strictEqual(asked(), 1);
    assert.deepStrictEqual(disk.get(file), png(3, 3, 3));
    assert.strictEqual(tool.unsaved.has(tab), true);

    await save(png(4), 1, { overwrite: true });
    assert.deepStrictEqual(disk.get(file), png(4));
    assert.strictEqual(tool.unsaved.has(tab), false);
    await draw(2);
    await save(png(5), 2);
    assert.strictEqual(asked(), 1);
    assert.deepStrictEqual(disk.get(file), png(5));
  });

  test('drops the edits and shows the file as it is once told to read it again', async () => {
    const { tool, page, tab, disk, draw, save, sent } = await opened();
    await draw(1);
    disk.set(file, png(3, 3, 3));
    await save(png(4), 1);
    await tool.receive(page, { type: 'readAgain', tab: tab.id });
    const painting = sent.findLast((message) => message.type === 'painting');
    assert.deepStrictEqual(painting?.objects, []);
    assert.strictEqual(tool.unsaved.has(tab), false);
    assert.deepStrictEqual(disk.get(file), png(3, 3, 3));
  });

  test('asks in the tab rather than closing it when the tab of a changed file is closed with Save from another', async () => {
    const { tool, page, tab, disk, draw, said } = await opened();
    await draw(1);
    tool.hide(page);
    disk.set(file, png(3, 3, 3));
    const saving = tool.unsaved.save(page, tab);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await tool.receive(page, {
      type: 'rendered',
      tab: tab.id,
      requestId: 'r1',
      bytes: png(4),
    });
    assert.strictEqual(await saving, false);
    assert.deepStrictEqual(said(), [plainOf(strings.editor.askedInTab(file))]);
    assert.deepStrictEqual(disk.get(file), png(3, 3, 3));
  });
});

suite('What a save of a painting writes', () => {
  test('writes the picture the page drew even once the edits were undone since, and the tab stays unsaved, as the old file was told saved', async () => {
    const { tool, tab, disk, draw, save } = await opened();
    await draw(1);
    await draw(0, []);
    await save(png(2, 2), 1);
    assert.deepStrictEqual(disk.get(file), png(2, 2));
    assert.strictEqual(tool.unsaved.has(tab), true);
    await draw(1);
    assert.strictEqual(tool.unsaved.has(tab), false);
  });

  test('saves nothing for edits the main process never got, if the page drew none of them', async () => {
    const { tab, tool, disk, save, said } = await opened();
    await save(undefined, 7);
    assert.deepStrictEqual(disk.get(file), png(1));
    assert.deepStrictEqual(said(), [
      plainOf(strings.paint.couldNotSave(file, [strings.paint.renderFailed])),
    ]);
    assert.strictEqual(tool.unsaved.has(tab), false);
  });

  test('says why a file cannot be written, as a read-only one only named its path', async () => {
    for (const [error, reason] of [
      [new ReadOnlyFile(file), strings.paint.readOnly],
      [
        new KeptBeside(path.resolve('/photos/.a.png.saving-1'), new Error()),
        strings.paint.keptBeside(path.resolve('/photos/.a.png.saving-1')),
      ],
    ] as const) {
      const { tool, draw, save, said } = await opened();
      const access: unknown = Reflect.get(tool, 'access');
      Reflect.set(Object(access), 'saveFile', () => Promise.reject(error));
      await draw(1);
      await save(png(2), 1);
      assert.deepStrictEqual(said(), [
        plainOf(strings.paint.couldNotSave(file, reason)),
      ]);
    }
  });

  test('keeps the date, place and camera noted in a photo it draws on, and saves the picture and says so where they cannot be kept', async () => {
    const photo = path.resolve('/photos/a.jpg');
    const noted = jpeg(...Buffer.from('Exif\0\0', 'latin1'));
    const asked: (readonly [Uint8Array, Uint8Array, string])[] = [];
    const { tool, draw, save, disk, said } = await opened(noted, photo);
    const access: unknown = Reflect.get(tool, 'access');
    let fails = false;
    Reflect.set(
      Object(access),
      'withMetadataOf',
      (original: Uint8Array, rendered: Uint8Array, extension: string) => {
        asked.push([original, rendered, extension]);
        return fails
          ? Promise.reject(new Error('No ExifTool'))
          : Promise.resolve(jpeg(9));
      },
    );
    await draw(1);
    await save(jpeg(2), 1);
    await draw(2);
    await save(jpeg(3), 2);
    assert.deepStrictEqual(asked, [
      [noted, jpeg(2), '.jpg'],
      [noted, jpeg(3), '.jpg'],
    ]);
    assert.deepStrictEqual(disk.get(photo), jpeg(9));
    fails = true;
    await draw(3);
    await save(jpeg(4), 3);
    assert.deepStrictEqual(disk.get(photo), jpeg(4));
    assert.ok(
      said().some((each) => each.includes('No ExifTool')),
      said().join('\n'),
    );
  });

  test('asks for no metadata of a picture that has none', async () => {
    const { tool, draw, save, disk } = await opened();
    const access: unknown = Reflect.get(tool, 'access');
    let asked = 0;
    Reflect.set(Object(access), 'withMetadataOf', () => {
      asked += 1;
      return Promise.reject(new Error('Asked'));
    });
    await draw(1);
    await save(png(2), 1);
    assert.deepStrictEqual(disk.get(file), png(2));
    assert.strictEqual(asked, 0);
  });

  test('goes on with the picture it opened once the system tells of its file though nothing in it changed, as the one another program wrote later was then drawn on', async () => {
    const { tool, tab, disk, draw, save, touched } = await opened();
    touched(file);
    await new Promise((resolve) => setTimeout(resolve, 0));
    await draw(1);
    disk.set(file, png(3, 3, 3));
    await save(png(4), 1, { overwrite: true });
    const served = await tool.image(
      new URL(`app://app/painted-image?tab=${tab.id}&v=1`),
    );
    assert.deepStrictEqual(new Uint8Array(await served.arrayBuffer()), png(1));
  });

  test('serializes show with saveInPlace so a stale stat from show cannot wipe a newly saved session or roll back onDisk', async () => {
    const { tool, page, tab, disk, draw, save, sent } = await opened();
    await draw(1);
    tool.hide(page);
    const access: unknown = Reflect.get(tool, 'access');
    const origStat: unknown = Reflect.get(Object(access), 'statFile');
    assert.ok(typeof origStat === 'function');
    let releaseFirstStat: (() => void) | undefined;
    let calls = 0;
    Reflect.set(Object(access), 'statFile', async (target: string) => {
      calls += 1;
      const result: unknown = await Reflect.apply(origStat, access, [target]);
      if (calls === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstStat = resolve;
        });
      }
      return result;
    });

    const showing = tool.show(page, tab);
    await new Promise((resolve) => setTimeout(resolve, 0));
    const saving = save(png(2, 2), 1);
    await new Promise((resolve) => setTimeout(resolve, 20));
    const savedBeforeShowFinished = sent.some(
      (message) => message.type === 'saved',
    );
    releaseFirstStat?.();
    await Promise.all([showing, saving]);

    assert.strictEqual(savedBeforeShowFinished, false);
    assert.deepStrictEqual(disk.get(file), png(2, 2));
    assert.strictEqual(tool.unsaved.has(tab), false);
    const lastPainting = sent.findLast(
      (message) => message.type === 'painting',
    );
    assert.deepStrictEqual(lastPainting?.objects, [box]);
    assert.strictEqual(
      sent.some((message) => message.type === 'saved'),
      true,
    );
  });

  test('preserves the original base across save, undo, save, and redo, and avoids poisoning baseBytes or failing on external delete when rendered bytes are supplied', async () => {
    const { tool, tab, disk, draw, save } = await opened(png(1));
    await draw(1);
    await save(png(2, 2), 1);
    await draw(0, []);
    await save(png(1), 0);
    await draw(1);
    disk.set(file, png(9, 9, 9));
    await save(png(4, 4), 1, { overwrite: true });
    const served = await tool.image(
      new URL(`app://app/painted-image?tab=${tab.id}&v=1`),
    );
    assert.deepStrictEqual(new Uint8Array(await served.arrayBuffer()), png(1));

    const h2 = await opened(png(1), path.resolve('/photos/b.png'));
    const file2 = path.resolve('/photos/b.png');
    await h2.draw(1);
    const sessions: unknown = Reflect.get(h2.tool, 'sessions');
    const getSession: unknown = Reflect.get(Object(sessions), 'get');
    assert.ok(typeof getSession === 'function');
    const sess: unknown = Reflect.apply(getSession, sessions, [h2.tab.id]);
    assert.ok(typeof sess === 'object' && sess !== null);
    Reflect.set(sess, 'baseBytes', undefined);
    h2.disk.delete(file2);
    await h2.save(png(5, 5), 1, { overwrite: true });
    assert.deepStrictEqual(h2.disk.get(file2), png(5, 5));
    assert.strictEqual(Reflect.get(sess, 'baseBytes'), undefined);
    assert.deepStrictEqual(Reflect.get(sess, 'objects'), []);
    const bakedReset = h2.sent.findLast(
      (message) => message.type === 'painting',
    );
    assert.strictEqual(bakedReset?.reset, true);
    const versionBeforeSwitch = bakedReset?.version;
    h2.tool.hide(h2.page);
    h2.sent.length = 0;
    await h2.tool.show(h2.page, h2.tab);
    assert.strictEqual(
      h2.sent.findLast((message) => message.type === 'painting')?.version,
      versionBeforeSwitch,
    );
    await h2.draw(2);
    await h2.save(png(6, 6, 6), 2);
    assert.deepStrictEqual(Reflect.get(sess, 'baseBytes'), png(5, 5));
    await h2.draw(1, []);
    await h2.save(undefined, 1);
    assert.deepStrictEqual(h2.disk.get(file2), png(5, 5));
  });

  test('bumps a hidden tab revision when ServedBaseCache evicts it and keeps session baseVersion in sync across repeated evictions', async () => {
    const h = harness();
    const fileA = path.resolve('/photos/big-a.png');
    const fileB = path.resolve('/photos/big-b.png');
    const bigA = new Uint8Array(110 * 1024 * 1024);
    bigA.set(png(1), 0);
    const bigB = new Uint8Array(110 * 1024 * 1024);
    bigB.set(png(2), 0);
    h.disk.set(fileA, bigA);
    h.disk.set(fileB, bigB);
    await h.tool.open(h.page, [fileA]);
    const tabA = h.tabs()[0];
    assert.ok(tabA !== undefined);
    const versionBefore = h.sent.findLast(
      (m) => m.type === 'painting',
    )?.version;
    await h.tool.image(new URL(`app://app/painted-image?tab=${tabA.id}&v=0`));
    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tabA.id,
      objects: [box],
      revision: 1,
    });
    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tabA.id,
      objects: [],
      revision: 0,
    });
    await h.tool.open(h.page, [fileB]);
    const tabB = h.tabs()[1];
    assert.ok(tabB !== undefined);
    await h.tool.image(new URL(`app://app/painted-image?tab=${tabB.id}&v=0`));
    h.sent.length = 0;
    await h.tool.show(h.page, tabA);
    const versionAfterFirst = h.sent.findLast(
      (m) => m.type === 'painting',
    )?.version;
    assert.notStrictEqual(versionAfterFirst, versionBefore);
    await h.tool.image(new URL(`app://app/painted-image?tab=${tabA.id}&v=1`));
    await h.tool.show(h.page, tabB);
    await h.tool.image(new URL(`app://app/painted-image?tab=${tabB.id}&v=1`));
    h.sent.length = 0;
    await h.tool.show(h.page, tabA);
    const versionAfterSecond = h.sent.findLast(
      (m) => m.type === 'painting',
    )?.version;
    assert.notStrictEqual(versionAfterSecond, versionAfterFirst);
    await h.tool.image(new URL(`app://app/painted-image?tab=${tabA.id}&v=2`));
    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: tabA.id,
      objects: [box],
      revision: 1,
    });
    await h.tool.show(h.page, tabB);
    h.sent.length = 0;
    await h.tool.show(h.page, tabA);
    assert.strictEqual(
      h.sent.findLast((m) => m.type === 'painting')?.version,
      versionAfterSecond,
    );
  });

  test('does not let a slow stale image read overwrite servedBases after a newer version replaced it', async () => {
    const { tool, page, tab, disk, draw } = await opened(png(1));
    const access: unknown = Reflect.get(tool, 'access');
    const origRead: unknown = Reflect.get(Object(access), 'readFile');
    assert.ok(typeof origRead === 'function');
    let releaseFirstRead: (() => void) | undefined;
    let reads = 0;
    Reflect.set(Object(access), 'readFile', async (target: string) => {
      reads += 1;
      const result: unknown = await Reflect.apply(origRead, access, [target]);
      if (reads === 1) {
        await new Promise<void>((resolve) => {
          releaseFirstRead = resolve;
        });
      }
      return result;
    });

    const slowFirst = tool.image(
      new URL(`app://app/painted-image?tab=${tab.id}&v=slow`),
    );
    await new Promise((resolve) => setTimeout(resolve, 0));
    disk.set(file, png(2, 2));
    await tool.receive(page, { type: 'refresh', tab: tab.id });
    await tool.image(new URL(`app://app/painted-image?tab=${tab.id}&v=fast`));
    releaseFirstRead?.();
    await slowFirst;

    await draw(1);
    const served = await tool.image(
      new URL(`app://app/painted-image?tab=${tab.id}&v=check`),
    );
    assert.deepStrictEqual(
      new Uint8Array(await served.arrayBuffer()),
      png(2, 2),
    );
  });

  test('reserves distinct target paths when two tabs saveToFolder concurrently within the same second', async () => {
    const h = harness();
    const file1 = path.resolve('/photos/one.png');
    const file2 = path.resolve('/photos/two.png');
    h.disk.set(file1, png(1));
    h.disk.set(file2, png(2));
    await h.tool.open(h.page, [file1]);
    await h.tool.open(h.page, [file2]);
    const [tab1, tab2] = h.tabs();
    assert.ok(tab1 !== undefined && tab2 !== undefined);
    const access: unknown = Reflect.get(h.tool, 'access');
    const origSave: unknown = Reflect.get(Object(access), 'saveFile');
    assert.ok(typeof origSave === 'function');
    let releaseSave1: (() => void) | undefined;
    let saveCalls = 0;
    Reflect.set(
      Object(access),
      'saveFile',
      async (target: string, bytes: Uint8Array) => {
        saveCalls += 1;
        if (saveCalls === 1) {
          await new Promise<void>((resolve) => {
            releaseSave1 = resolve;
          });
        }
        await Reflect.apply(origSave, access, [target, bytes]);
      },
    );

    const p1 = h.tool.receive(h.page, {
      type: 'saveToFolder',
      tab: tab1.id,
      bytes: png(10),
      revision: 0,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    const p2 = h.tool.receive(h.page, {
      type: 'saveToFolder',
      tab: tab2.id,
      bytes: png(20),
      revision: 0,
    });
    await new Promise((resolve) => setTimeout(resolve, 0));
    releaseSave1?.();
    await Promise.all([p1, p2]);

    assert.strictEqual(h.saved.size, 2);
    const [root1, root2] = h.tabs().map((each) => each.root);
    assert.ok(root1 !== undefined && root2 !== undefined);
    assert.notStrictEqual(root1, root2);
    assert.deepStrictEqual(h.saved.get(root1), png(10));
    assert.deepStrictEqual(h.saved.get(root2), png(20));
  });

  test('awaits post-save statVersion before liveness checks and session reads so mid-stat edits keep baseBytes and mid-stat closes do not leak onDisk or setRoot', async () => {
    const h = harness();
    await h.tool.openCapture(png(1, 2));
    const captureTab = h.tabs()[0];
    assert.ok(captureTab !== undefined);
    const initialVersion = h.sent.findLast(
      (message) => message.type === 'painting',
    )?.version;
    const access: unknown = Reflect.get(h.tool, 'access');
    const origStat: unknown = Reflect.get(Object(access), 'statFile');
    assert.ok(typeof origStat === 'function');
    const statEntered = Promise.withResolvers<void>();
    const statGate = Promise.withResolvers<void>();
    Reflect.set(Object(access), 'statFile', async (target: string) => {
      statEntered.resolve();
      await statGate.promise;
      return Reflect.apply(origStat, access, [target]);
    });

    const savingCapture = h.tool.receive(h.page, {
      type: 'saveToFolder',
      tab: captureTab.id,
      revision: 0,
    });
    await statEntered.promise;
    await h.tool.receive(h.page, {
      type: 'syncObjects',
      tab: captureTab.id,
      objects: [box],
      revision: 1,
    });
    statGate.resolve();
    await savingCapture;

    const afterCaptureSave = h.sent.findLast(
      (message) => message.type === 'painting',
    );
    assert.strictEqual(afterCaptureSave?.version, initialVersion);
    assert.strictEqual(h.tool.unsaved.has(captureTab), true);

    const closedCase = await opened(png(9));
    await closedCase.draw(1);
    await closedCase.draw(0, []);
    const closedAccess: unknown = Reflect.get(closedCase.tool, 'access');
    const closedOrigSave: unknown = Reflect.get(
      Object(closedAccess),
      'saveFile',
    );
    const closedOrigStat: unknown = Reflect.get(
      Object(closedAccess),
      'statFile',
    );
    assert.ok(typeof closedOrigSave === 'function');
    assert.ok(typeof closedOrigStat === 'function');
    let closedWrote = false;
    let closedPostSaveStatted = false;
    const closeStatEntered = Promise.withResolvers<void>();
    const closeStatGate = Promise.withResolvers<void>();
    Reflect.set(
      Object(closedAccess),
      'saveFile',
      async (target: string, bytes: Uint8Array) => {
        await Reflect.apply(closedOrigSave, closedAccess, [target, bytes]);
        closedWrote = true;
      },
    );
    Reflect.set(Object(closedAccess), 'statFile', async (target: string) => {
      if (closedWrote && !closedPostSaveStatted) {
        closedPostSaveStatted = true;
        closeStatEntered.resolve();
        await closeStatGate.promise;
      }
      return Reflect.apply(closedOrigStat, closedAccess, [target]);
    });

    const inPlace = closedCase.save(png(9), 0);
    await closeStatEntered.promise;
    assert.strictEqual(closedWrote, true);
    closedCase.closeTab(closedCase.tab);
    closeStatGate.resolve();
    await inPlace;

    const onDisk: unknown = Reflect.get(closedCase.tool, 'onDisk');
    const servedBases: unknown = Reflect.get(closedCase.tool, 'servedBases');
    assert.ok(onDisk instanceof Map);
    assert.strictEqual(onDisk.has(closedCase.tab.id), false);
    assert.ok(typeof servedBases === 'object' && servedBases !== null);
    const getServed: unknown = Reflect.get(servedBases, 'get');
    assert.ok(typeof getServed === 'function');
    assert.strictEqual(
      Reflect.apply(getServed, servedBases, [closedCase.tab.id]),
      undefined,
    );

    const folderClosed = harness();
    await folderClosed.tool.openCapture(png(7, 8));
    const folderTab = folderClosed.tabs()[0];
    assert.ok(folderTab !== undefined);
    const folderShell: unknown = Reflect.get(folderClosed.tool, 'shell');
    let setRootCalls = 0;
    assert.ok(typeof folderShell === 'object' && folderShell !== null);
    const origSetRoot: unknown = Reflect.get(folderShell, 'setRoot');
    assert.ok(typeof origSetRoot === 'function');
    Reflect.set(folderShell, 'setRoot', (id: string, root: string) => {
      setRootCalls += 1;
      Reflect.apply(origSetRoot, folderShell, [id, root]);
    });
    const folderAccess: unknown = Reflect.get(folderClosed.tool, 'access');
    const folderOrigSave: unknown = Reflect.get(
      Object(folderAccess),
      'saveFile',
    );
    const folderOrigStat: unknown = Reflect.get(
      Object(folderAccess),
      'statFile',
    );
    assert.ok(typeof folderOrigSave === 'function');
    assert.ok(typeof folderOrigStat === 'function');
    let folderWrote = false;
    let folderPostSaveStatted = false;
    const folderStatEntered = Promise.withResolvers<void>();
    const folderStatGate = Promise.withResolvers<void>();
    Reflect.set(
      Object(folderAccess),
      'saveFile',
      async (target: string, bytes: Uint8Array) => {
        await Reflect.apply(folderOrigSave, folderAccess, [target, bytes]);
        folderWrote = true;
      },
    );
    Reflect.set(Object(folderAccess), 'statFile', async (target: string) => {
      if (folderWrote && !folderPostSaveStatted) {
        folderPostSaveStatted = true;
        folderStatEntered.resolve();
        await folderStatGate.promise;
      }
      return Reflect.apply(folderOrigStat, folderAccess, [target]);
    });

    const savingFolder = folderClosed.tool.receive(folderClosed.page, {
      type: 'saveToFolder',
      tab: folderTab.id,
      revision: 0,
    });
    await folderStatEntered.promise;
    assert.strictEqual(folderWrote, true);
    folderClosed.closeTab(folderTab);
    folderStatGate.resolve();
    await savingFolder;

    const folderOnDisk: unknown = Reflect.get(folderClosed.tool, 'onDisk');
    assert.ok(folderOnDisk instanceof Map);
    assert.strictEqual(folderOnDisk.has(folderTab.id), false);
    assert.strictEqual(setRootCalls, 0);
  });
});
