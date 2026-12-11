import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { afterAll, beforeAll, suite, test } from 'vitest';
import {
  exifToolAt,
  exifToolProgram,
  type ExifToolClient,
} from '../../../../../tools/commander/main/exifTool';
import { verifyEncodedImage } from '../../../../../tools/commander/main/changeImages';
import { exifToolMetadata } from '../../../../../tools/commander/main/exifToolMetadata';
import { storedSizeOf } from '../../../../../tools/commander/shared/imageHeader';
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

function firstExifRecord(output: string): Record<string, unknown> {
  const parsed: unknown = JSON.parse(output);
  if (!Array.isArray(parsed) || parsed.length === 0) {
    return {};
  }
  const first: unknown = parsed[0];
  if (typeof first !== 'object' || first === null || Array.isArray(first)) {
    return {};
  }
  const record: Record<string, unknown> = {};
  for (const [key, value] of Object.entries(first)) {
    record[key] = value;
  }
  return record;
}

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

  test('reads all 8 EXIF orientation values and copies photo metadata cleanly while resetting orientation, dimensions, thumbnail, and ICC profile', async () => {
    for (let orientation = 1; orientation <= 8; orientation++) {
      const file = path.join(folder, `orient-${orientation}.jpg`);
      fs.writeFileSync(file, sampleJpeg());
      await client.run([
        '-overwrite_original',
        `-EXIF:Orientation#=${orientation}`,
        file,
      ]);
      const info = (await metadata.read([file])).get(file);
      assert.strictEqual(info?.orientation, orientation);
    }

    const source = path.join(folder, 'iphone-source.jpg');
    const thumb = path.join(folder, 'thumb.jpg');
    fs.writeFileSync(source, sampleJpeg());
    fs.writeFileSync(thumb, sampleJpeg());
    await client.run([
      '-overwrite_original',
      '-EXIF:DateTimeOriginal=2026:10:23 10:46:15',
      '-EXIF:OffsetTimeOriginal=+02:00',
      '-EXIF:Make=Apple',
      '-EXIF:Model=iPhone 16 Pro',
      '-EXIF:GPSLatitude=47.4979',
      '-EXIF:GPSLatitudeRef=N',
      '-EXIF:GPSLongitude=19.0402',
      '-EXIF:GPSLongitudeRef=E',
      '-XMP:DateCreated=2026:10:23 10:46:15+02:00',
      '-EXIF:Orientation#=6',
      '-EXIF:ExifImageWidth=5712',
      '-EXIF:ExifImageHeight=4284',
      `-ThumbnailImage<=${thumb}`,
      source,
    ]);

    const targetJpg = path.join(folder, 'resized-target.jpg');
    const targetWebp = path.join(folder, 'resized-target.webp');
    const targetPng = path.join(folder, 'resized-target.png');
    fs.writeFileSync(targetJpg, sampleJpeg());
    fs.writeFileSync(targetWebp, sampleWebp());
    fs.writeFileSync(targetPng, samplePng());

    assert.ok(metadata.copyMetadata !== undefined);
    await metadata.copyMetadata(source, targetJpg, {
      width: 3024,
      height: 4032,
    });
    await metadata.copyMetadata(source, targetWebp, {
      width: 3024,
      height: 4032,
    });
    await metadata.copyMetadata(source, targetPng, {
      width: 3024,
      height: 4032,
    });

    for (const [target, mime] of [
      [targetJpg, 'image/jpeg'],
      [targetWebp, 'image/webp'],
      [targetPng, 'image/png'],
    ] as const) {
      const updated = new Uint8Array(fs.readFileSync(target));
      const size = storedSizeOf(updated);
      assert.ok(size !== undefined, target);
      verifyEncodedImage(updated, mime, size);
    }

    const { output } = await client.run([
      '-json',
      '-n',
      '-DateTimeOriginal',
      '-OffsetTimeOriginal',
      '-Make',
      '-Model',
      '-GPSLatitude',
      '-GPSLongitude',
      '-XMP:DateCreated',
      '-Orientation',
      '-ExifImageWidth',
      '-ExifImageHeight',
      '-ColorSpace',
      '-ThumbnailImage',
      '-ICC_Profile',
      targetJpg,
    ]);
    const copied = firstExifRecord(output);
    assert.strictEqual(copied.DateTimeOriginal, '2026:10:23 10:46:15');
    assert.strictEqual(copied.OffsetTimeOriginal, '+02:00');
    assert.strictEqual(copied.DateCreated, '2026:10:23 10:46:15+02:00');
    assert.strictEqual(copied.Make, 'Apple');
    assert.strictEqual(copied.Model, 'iPhone 16 Pro');
    assert.ok(Math.abs(Number(copied.GPSLatitude) - 47.4979) < 0.001);
    assert.ok(Math.abs(Number(copied.GPSLongitude) - 19.0402) < 0.001);
    assert.strictEqual(copied.Orientation, 1);
    assert.strictEqual(copied.ExifImageWidth, 3024);
    assert.strictEqual(copied.ExifImageHeight, 4032);
    assert.strictEqual(copied.ColorSpace, 1);
    assert.strictEqual(copied.ThumbnailImage, undefined);
    assert.strictEqual(copied.ICC_Profile, undefined);

    const crossInfo = await metadata.read([targetWebp, targetPng]);
    assert.strictEqual(
      crossInfo.get(targetWebp)?.camera,
      'Apple iPhone 16 Pro',
    );
    assert.strictEqual(crossInfo.get(targetWebp)?.date?.year, 2026);
    assert.strictEqual(crossInfo.get(targetWebp)?.orientation, 1);
    assert.strictEqual(crossInfo.get(targetPng)?.camera, 'Apple iPhone 16 Pro');
    assert.strictEqual(crossInfo.get(targetPng)?.date?.year, 2026);
    assert.strictEqual(crossInfo.get(targetPng)?.orientation, 1);

    const pngToJpg = path.join(folder, 'from-png.jpg');
    const webpToJpg = path.join(folder, 'from-webp.jpg');
    fs.writeFileSync(pngToJpg, sampleJpeg());
    fs.writeFileSync(webpToJpg, sampleJpeg());
    await metadata.copyMetadata(targetPng, pngToJpg, {
      width: 3024,
      height: 4032,
    });
    await metadata.copyMetadata(targetWebp, webpToJpg, {
      width: 3024,
      height: 4032,
    });
    const roundTripped = await metadata.read([pngToJpg, webpToJpg]);
    assert.strictEqual(
      roundTripped.get(pngToJpg)?.camera,
      'Apple iPhone 16 Pro',
    );
    assert.strictEqual(
      roundTripped.get(webpToJpg)?.camera,
      'Apple iPhone 16 Pro',
    );

    const iccFile = path.join(
      appFolder,
      'node_modules',
      'pdfjs-dist',
      'iccs',
      'CGATS001Compat-v2-micro.icc',
    );
    const iccSource = path.join(folder, 'with-icc.jpg');
    const iccTarget = path.join(folder, 'without-icc.jpg');
    fs.writeFileSync(iccSource, sampleJpeg());
    fs.writeFileSync(iccTarget, sampleJpeg());
    await client.run([
      '-overwrite_original',
      `-ICC_Profile<=${iccFile}`,
      '-EXIF:Make=Apple',
      iccSource,
    ]);
    const beforeIcc = firstExifRecord(
      (await client.run(['-json', '-ProfileClass', iccSource])).output,
    );
    assert.ok(typeof beforeIcc.ProfileClass === 'string');
    await metadata.copyMetadata(iccSource, iccTarget, {
      width: 100,
      height: 80,
    });
    const afterIcc = firstExifRecord(
      (await client.run(['-json', '-Make', '-ProfileClass', iccTarget])).output,
    );
    assert.strictEqual(afterIcc.Make, 'Apple');
    assert.strictEqual(afterIcc.ProfileClass, undefined);

    const bareSource = path.join(folder, 'bare-source.jpg');
    const bareTarget = path.join(folder, 'bare-target.jpg');
    fs.writeFileSync(bareSource, sampleJpeg());
    fs.writeFileSync(bareTarget, sampleJpeg());
    await metadata.copyMetadata(bareSource, bareTarget, {
      width: 100,
      height: 80,
    });
    assert.strictEqual(
      (await metadata.read([bareTarget])).get(bareTarget)?.orientation,
      1,
    );

    const corruptTarget = path.join(folder, 'corrupt-target.jpg');
    fs.writeFileSync(corruptTarget, Buffer.from('not a valid jpeg'));
    await assert.rejects(
      metadata.copyMetadata(source, corruptTarget, { width: 100, height: 80 }),
    );

    const percentSource = path.join(folder, '50%off photo%20final.jpg');
    const percentTarget = path.join(folder, 'percent-target.jpg');
    fs.writeFileSync(percentSource, sampleJpeg());
    fs.writeFileSync(percentTarget, sampleJpeg());
    await client.run([
      '-overwrite_original',
      '-EXIF:Make=Leica',
      '-EXIF:DateTimeOriginal=2026:08:01 14:30:00',
      percentSource,
    ]);
    await metadata.copyMetadata(percentSource, percentTarget, {
      width: 200,
      height: 150,
    });
    const percentInfo = (await metadata.read([percentTarget])).get(
      percentTarget,
    );
    assert.strictEqual(percentInfo?.camera, 'Leica');
    assert.strictEqual(percentInfo?.date?.year, 2026);
    assert.strictEqual(percentInfo?.orientation, 1);

    const twoFrameGif = new Uint8Array([
      0x47, 0x49, 0x46, 0x38, 0x39, 0x61, 2, 0, 2, 0, 0x80, 0, 0, 255, 0, 0, 0,
      0, 255, 0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00, 0x2c, 0, 0, 0, 0,
      2, 0, 2, 0, 0, 0x02, 0x02, 0x4c, 0x01, 0x00, 0x21, 0xf9, 0x04, 0x00, 0x0a,
      0x00, 0x00, 0x00, 0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0, 0x02, 0x02, 0x4c, 0x01,
      0x00, 0x3b,
    ]);
    const animGif = path.join(folder, 'anim.gif');
    fs.writeFileSync(animGif, twoFrameGif);
    const animRead = await metadata.read([animGif, source]);
    assert.strictEqual(animRead.get(animGif)?.animated, true);
    assert.strictEqual(animRead.get(source)?.animated, undefined);

    const abortTarget = path.join(folder, 'abort-target.jpg');
    fs.writeFileSync(abortTarget, sampleJpeg());
    const abortCtrl = new AbortController();
    const copyJob = metadata.copyMetadata(
      source,
      abortTarget,
      { width: 100, height: 80 },
      abortCtrl.signal,
    );
    abortCtrl.abort();
    await copyJob.catch(() => undefined);

    assert.deepStrictEqual(
      fs.readdirSync(folder).filter((name) => name.includes('_exiftool_tmp')),
      [],
    );
  });
});
