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
});
