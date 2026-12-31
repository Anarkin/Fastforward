import * as assert from 'node:assert';
import * as path from 'node:path';
import { suite, test } from 'vitest';
import { maxImageSize } from '../../../../../lib/shared/images';
import { strings } from '../../../../../lib/shared/strings';
import {
  unattachedShell,
  type Notice,
  type Tab,
} from '../../../../../shell/main/toolContract';
import { PaintTool } from '../../../../../tools/paint/main/tool';
import { paintedImageRoute } from '../../../../../tools/paint/shared/images';
import type { BoxObject } from '../../../../../tools/paint/shared/objects';
import { pngBytes } from './paintToolFixtures';

const textBox: BoxObject = {
  id: 'b1',
  type: 'box',
  color: '#ff0000',
  borderWidth: 2,
  x: 10,
  y: 20,
  width: 80,
  height: 40,
  text: 'hello',
  font: 'sans',
  fontSizeEm: 2,
};

suite(
  'Paint baked save reset, clean undo base restore, and reload race',
  () => {
    test('resets session as baked with savedTo notice, restores servedBase on undo-to-clean without re-reading disk, and guards reset postPainting against racing syncObjects', async () => {
      const sourceA = path.resolve('/tmp/paint-baked-a.png');
      const sourceB = path.resolve('/tmp/paint-baked-b.png');
      const tabA: Tab = { id: 'ta', tool: 'paint', root: sourceA };
      const tabB: Tab = { id: 'tb', tool: 'paint', root: sourceB };
      const posted: unknown[] = [];
      const notices: Notice[] = [];
      const page = {
        post: (msg: unknown) => posted.push(msg),
        disposed: false,
      };
      const giantPng = Buffer.allocUnsafe(maxImageSize);
      giantPng.set(pngBytes, 0);
      const smallMeta = Buffer.concat([
        Buffer.from(pngBytes),
        Buffer.from('tEXtAuthor\0Test', 'latin1'),
      ]);
      let versionA = 'va1';
      let onDiskA: Uint8Array = smallMeta;
      let readACalls = 0;
      let statGate: PromiseWithResolvers<void> | undefined;
      let blockOnStatA:
        | {
            remaining: number;
            readonly entered: PromiseWithResolvers<void>;
            readonly gate: PromiseWithResolvers<void>;
          }
        | undefined;
      const metadataCalls: Uint8Array[] = [];

      const tool = new PaintTool({
        realSize: () => false,
        saveRealSize: () => Promise.resolve(),
        saveFolder: () => path.resolve('/downloads'),
        saveFile: (_file, bytes) => {
          onDiskA = bytes;
          return Promise.resolve();
        },
        readFile: (file) => {
          if (file === sourceA) {
            readACalls += 1;
            return Promise.resolve(Buffer.from(onDiskA));
          }
          return Promise.resolve(giantPng);
        },
        statFile: async (file) => {
          if (file === sourceA && blockOnStatA !== undefined) {
            blockOnStatA.remaining -= 1;
            if (blockOnStatA.remaining === 0) {
              const active = blockOnStatA;
              blockOnStatA = undefined;
              active.entered.resolve();
              await active.gate.promise;
            }
          }
          if (file === sourceA && statGate !== undefined) {
            await statGate.promise;
          }
          return {
            isFile: true,
            size: file === sourceA ? onDiskA.byteLength : giantPng.byteLength,
            version: file === sourceA ? versionA : 'vb1',
          };
        },
        withMetadataOf: (orig, rendered) => {
          metadataCalls.push(orig);
          return Promise.resolve(rendered);
        },
      });
      tool.attach({
        ...unattachedShell,
        page: () => page,
        pages: () => [page],
        tabs: () => [tabA, tabB],
        holds: () => true,
        notice: (_p, notice) => notices.push(notice),
      });

      await tool.show(page, tabA);
      await tool.image(new URL(`app://app${paintedImageRoute}?tab=ta&v=va1`));
      assert.strictEqual(readACalls, 1);
      await tool.receive(page, {
        type: 'syncObjects',
        tab: 'ta',
        objects: [textBox],
        revision: 1,
      });
      await tool.show(page, tabB);
      await tool.image(new URL(`app://app${paintedImageRoute}?tab=tb&v=vb1`));
      await tool.show(page, tabA);
      await tool.receive(page, {
        type: 'syncObjects',
        tab: 'ta',
        objects: [],
        revision: 0,
      });
      await tool.receive(page, {
        type: 'syncObjects',
        tab: 'ta',
        objects: [textBox],
        revision: 1,
      });
      await tool.receive(page, {
        type: 'save',
        tab: 'ta',
        bytes: pngBytes,
        revision: 1,
      });
      assert.strictEqual(readACalls, 1);
      assert.strictEqual(metadataCalls.length, 1);
      assert.deepStrictEqual(Buffer.from(metadataCalls[0] ?? []), smallMeta);

      await tool.receive(page, {
        type: 'syncObjects',
        tab: 'ta',
        objects: [],
        revision: 0,
      });
      await tool.receive(page, {
        type: 'save',
        tab: 'ta',
        revision: 0,
      });
      await tool.show(page, tabB);
      await tool.image(new URL(`app://app${paintedImageRoute}?tab=tb&v=vb1`));
      await tool.show(page, tabA);
      await tool.receive(page, {
        type: 'syncObjects',
        tab: 'ta',
        objects: [textBox],
        revision: 2,
      });
      versionA = 'va2';
      posted.length = 0;
      notices.length = 0;
      const postPaintingEntered = Promise.withResolvers<void>();
      const bakedPostGate = Promise.withResolvers<void>();
      blockOnStatA = {
        remaining: 2,
        entered: postPaintingEntered,
        gate: bakedPostGate,
      };
      const bakedSave = tool.receive(page, {
        type: 'save',
        tab: 'ta',
        bytes: pngBytes,
        revision: 2,
        overwrite: true,
      });
      await postPaintingEntered.promise;
      const racingDuringBake = tool.receive(page, {
        type: 'syncObjects',
        tab: 'ta',
        objects: [textBox],
        revision: 3,
      });
      bakedPostGate.resolve();
      await Promise.all([bakedSave, racingDuringBake]);

      const resetMsg = posted
        .map((entry) => Reflect.get(Object(entry), 'message'))
        .find(
          (msg) =>
            typeof msg === 'object' &&
            msg !== null &&
            Reflect.get(msg, 'type') === 'painting' &&
            Reflect.get(msg, 'reset') === true,
        );
      assert.ok(resetMsg !== undefined);
      assert.deepStrictEqual(Reflect.get(Object(resetMsg), 'objects'), []);
      assert.strictEqual(tool.unsaved.has(tabA), false);
      assert.deepStrictEqual(notices.at(-1), {
        level: 'info',
        message: strings.paint.savedTo(sourceA),
      });

      await tool.receive(page, {
        type: 'syncObjects',
        tab: 'ta',
        objects: [textBox],
        revision: 3,
      });
      versionA = 'va3';
      statGate = Promise.withResolvers<void>();
      posted.length = 0;
      const reloading = tool.receive(page, { type: 'readAgain', tab: 'ta' });
      const racingSync = tool.receive(page, {
        type: 'syncObjects',
        tab: 'ta',
        objects: [textBox],
        revision: 4,
      });
      statGate.resolve();
      statGate = undefined;
      await Promise.all([reloading, racingSync]);
      const reloadPainting = posted
        .map((entry) => Reflect.get(Object(entry), 'message'))
        .find(
          (msg) =>
            typeof msg === 'object' &&
            msg !== null &&
            Reflect.get(msg, 'type') === 'painting',
        );
      assert.ok(reloadPainting !== undefined);
      assert.strictEqual(Reflect.get(Object(reloadPainting), 'reset'), true);
      assert.deepStrictEqual(
        Reflect.get(Object(reloadPainting), 'objects'),
        [],
      );
    });

    test('keeps concurrent edits dirty when save omits revision on a clean tab while asksToSaveOver yields', async () => {
      const source = path.resolve('/tmp/paint-clean-race.png');
      const tab: Tab = { id: 'tc', tool: 'paint', root: source };
      const page = { post: () => {}, disposed: false };
      let statGate: PromiseWithResolvers<void> | undefined;
      let onDisk: Uint8Array = pngBytes;

      const tool = new PaintTool({
        realSize: () => false,
        saveRealSize: () => Promise.resolve(),
        saveFolder: () => path.resolve('/downloads'),
        saveFile: (_file, bytes) => {
          onDisk = bytes;
          return Promise.resolve();
        },
        readFile: () => Promise.resolve(Buffer.from(onDisk)),
        statFile: async () => {
          if (statGate !== undefined) {
            await statGate.promise;
          }
          return { isFile: true, size: onDisk.byteLength, version: 'vc1' };
        },
      });
      tool.attach({
        ...unattachedShell,
        page: () => page,
        pages: () => [page],
        tabs: () => [tab],
        holds: () => true,
      });

      await tool.show(page, tab);
      await tool.image(new URL(`app://app${paintedImageRoute}?tab=tc&v=vc1`));

      statGate = Promise.withResolvers<void>();
      const saving = tool.receive(page, { type: 'save', tab: 'tc' });
      await tool.receive(page, {
        type: 'syncObjects',
        tab: 'tc',
        objects: [textBox],
        revision: 1,
      });
      statGate.resolve();
      statGate = undefined;
      await saving;

      assert.strictEqual(tool.unsaved.has(tab), true);
    });
  },
);
