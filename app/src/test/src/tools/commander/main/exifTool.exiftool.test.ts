import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import {
  exifToolAt,
  exifToolProgram,
  type ExifToolClient,
} from '../../../../../tools/commander/main/exifTool';
import { exifToolMetadata } from '../../../../../tools/commander/main/exifToolMetadata';
import type { MediaMetadataAccess } from '../../../../../tools/commander/main/mediaMetadata';
import {
  sampleJpeg,
  sampleMkv,
  samplePng,
  sampleQuickTimeVideo,
  sampleWebp,
} from '../../../../helpers/mediaFiles';
import { removeFolder, tempFolder } from '../../../../helpers/tempFolders';

const appFolder = path.join(__dirname, '..', '..', '..', '..', '..', '..');

suite('ExifTool metadata integration', () => {
  let folder: string;
  let client: ExifToolClient;
  let metadata: MediaMetadataAccess;

  beforeAll(() => {
    folder = tempFolder('exiftool');
    const program = exifToolProgram({
      packaged: false,
      resourcesPath: '',
      appPath: appFolder,
      platform: process.platform,
      arch: process.arch,
    });
    client = exifToolAt(program);
    metadata = exifToolMetadata(client);
  });

  afterAll(async () => {
    await metadata.dispose?.();
    removeFolder(folder);
  });

  test('writes and reads back dates on JPEG, PNG, WebP, MP4, and MOV, and reads MKV as read-only', async () => {
    const jpg = path.join(folder, 'photo.jpg');
    const png = path.join(folder, 'shot.png');
    const webp = path.join(folder, 'export.webp');
    const mp4 = path.join(folder, 'clip.mp4');
    const mov = path.join(folder, 'iphone.mov');
    const mkv = path.join(folder, 'screen.mkv');
    const unicodeJpg = path.join(folder, 'fotó-árvíztűrő.jpg');

    fs.writeFileSync(jpg, sampleJpeg());
    fs.writeFileSync(png, samplePng());
    fs.writeFileSync(webp, sampleWebp());
    fs.writeFileSync(mp4, sampleQuickTimeVideo('isom'));
    fs.writeFileSync(mov, sampleQuickTimeVideo('qt  '));
    fs.writeFileSync(mkv, sampleMkv(Date.UTC(2025, 4, 15, 10, 20, 30)));
    fs.writeFileSync(unicodeJpg, sampleJpeg());

    const initial = await metadata.read([jpg, png, webp, mp4, mov, mkv]);
    assert.strictEqual(initial.get(jpg)?.date, undefined);
    assert.strictEqual(initial.get(jpg)?.writeKind, 'image');
    assert.strictEqual(initial.get(mp4)?.writeKind, 'video');
    assert.strictEqual(initial.get(mkv)?.writeKind, 'readonly');
    assert.ok(initial.get(mkv)?.date !== undefined);

    const target = {
      year: 2026,
      month: 10,
      day: 23,
      hour: 7,
      minute: 2,
      second: 45,
      offsetMinutes: 120,
    };

    for (const file of [jpg, png, webp, mp4, mov, unicodeJpg]) {
      await metadata.writeDate(file, target, 120);
    }

    const updated = await metadata.read([
      jpg,
      png,
      webp,
      mp4,
      mov,
      unicodeJpg,
      mkv,
    ]);
    for (const file of [jpg, png, webp, mp4, mov, unicodeJpg]) {
      const date = updated.get(file)?.date;
      assert.ok(date !== undefined, file);
      assert.strictEqual(date.year, 2026, file);
      assert.strictEqual(date.month, 10, file);
      assert.strictEqual(date.day, 23, file);
      assert.strictEqual(date.hour, 7, file);
      assert.strictEqual(date.minute, 2, file);
      assert.strictEqual(date.second, 45, file);
    }

    await assert.rejects(
      metadata.writeDate(mkv, target, 120),
      /cannot be written/i,
    );

    await client.run(['-overwrite_original', '-Model=iPhone 16 Pro', jpg]);
    const detailed = await metadata.read([jpg, png, webp]);
    assert.strictEqual(detailed.get(jpg)?.camera, 'iPhone 16 Pro');
    assert.ok((detailed.get(jpg)?.width ?? 0) > 0);
    assert.ok((detailed.get(jpg)?.height ?? 0) > 0);
    assert.strictEqual(detailed.get(png)?.width, 4);
    assert.strictEqual(detailed.get(png)?.height, 4);
    assert.ok((detailed.get(webp)?.width ?? 0) > 0);
    assert.ok((detailed.get(webp)?.height ?? 0) > 0);
  });

  test('rejects unsafe stdin arguments, handles tricky filenames safely, and supports active and queued abort signals', async () => {
    await assert.rejects(
      client.run(['-ver\n-execute']),
      /unsupported control characters/i,
    );
    await assert.rejects(
      client.run(['#comment']),
      /unsupported control characters/i,
    );
    await assert.rejects(
      client.run([' leading-space']),
      /unsupported control characters/i,
    );
    await assert.rejects(client.run(['--']), /unsupported control characters/i);

    const tricky = path.join(folder, 'photo{ready1}.jpg');
    const dashed = path.join(folder, '-leading-dash.jpg');
    fs.writeFileSync(tricky, sampleJpeg());
    fs.writeFileSync(dashed, sampleJpeg());
    const target = {
      year: 2026,
      month: 6,
      day: 7,
      hour: 19,
      minute: 10,
      second: 18,
      offsetMinutes: 60,
    };
    await metadata.writeDate(tricky, target, 60);
    await metadata.writeDate(dashed, target, 60);
    const readTricky = await metadata.read([tricky, dashed]);
    assert.strictEqual(readTricky.get(tricky)?.date?.year, 2026);
    assert.strictEqual(readTricky.get(tricky)?.date?.month, 6);
    assert.strictEqual(readTricky.get(dashed)?.date?.year, 2026);

    const activeAbort = new AbortController();
    const activeRun = client.run(['-ver'], { signal: activeAbort.signal });
    activeAbort.abort();
    await assert.rejects(
      activeRun,
      (error: unknown) => error instanceof Error && error.name === 'AbortError',
    );

    const queuedAbort = new AbortController();
    const first = client.run(['-ver']);
    const second = client.run(['-ver'], { signal: queuedAbort.signal });
    const secondRejected = assert.rejects(
      second,
      (error: unknown) => error instanceof Error && error.name === 'AbortError',
    );
    queuedAbort.abort();
    const firstOutput = await first;
    assert.match(firstOutput.output.trim(), /^\d+\.\d+/);
    await secondRejected;

    const clean = path.join(folder, 'after-error.jpg');
    fs.writeFileSync(clean, sampleJpeg());
    const badOption = await client.run(['-9']);
    assert.match(badOption.errors, /Unknown option/i);
    await client.run([path.join(folder, 'does-not-exist.jpg')]);
    await metadata.writeDate(clean, target, 60);
    const verified = await metadata.read([clean]);
    assert.strictEqual(verified.get(clean)?.date?.year, 2026);

    const abortDuringWrite = path.join(folder, 'abort-write.jpg');
    fs.writeFileSync(abortDuringWrite, sampleJpeg());
    const writeAbort = new AbortController();
    const writing = metadata.writeDate(
      abortDuringWrite,
      { ...target, year: 2027 },
      60,
      writeAbort.signal,
    );
    writeAbort.abort();
    await writing;
    const readAfterAbort = await metadata.read([abortDuringWrite]);
    assert.strictEqual(readAfterAbort.get(abortDuringWrite)?.date?.year, 2027);
    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.includes('_exiftool_tmp')),
      [],
    );
  });
});
