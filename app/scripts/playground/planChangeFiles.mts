import { png } from './formats.mts';
import { images } from './gitImages.mts';
import type { PlanBuilder, PlanOptions } from './filesPlan.mts';

const qtEpochOffsetSeconds = 2_082_844_800;

function sampleJpeg(): Buffer {
  return Buffer.from(images.jpg[0], 'base64');
}

function sampleWebp(): Buffer {
  return Buffer.from(images.webp[0], 'base64');
}

function ascii(value: string): Buffer {
  return Buffer.from(`${value}\0`, 'ascii');
}

function ifdEntry(
  tag: number,
  type: number,
  count: number,
  valueOrOffset: number,
): Buffer {
  const buf = Buffer.alloc(12);
  buf.writeUInt16BE(tag, 0);
  buf.writeUInt16BE(type, 2);
  buf.writeUInt32BE(count, 4);
  buf.writeUInt32BE(valueOrOffset, 8);
  return buf;
}

function ebmlSize(length: number): Buffer {
  return Buffer.from([0x80 | length]);
}

function jpegWithExif(
  dateTime: string,
  make = 'Apple',
  model = 'iPhone 16 Pro',
): Buffer {
  const jpeg = sampleJpeg();
  const makeBytes = ascii(make);
  const modelBytes = ascii(model);
  const dateBytes = ascii(dateTime);

  const ifd0Count = 4;
  const ifd0Offset = 8;
  const ifd0Size = 2 + ifd0Count * 12 + 4;
  const exifIfdOffset = ifd0Offset + ifd0Size;
  const exifCount = 2;
  const exifIfdSize = 2 + exifCount * 12 + 4;
  let dataOffset = exifIfdOffset + exifIfdSize;

  const dataChunks: Buffer[] = [];
  const allocate = (bytes: Buffer): number => {
    const start = dataOffset;
    dataChunks.push(bytes);
    dataOffset += bytes.length;
    if (dataOffset % 2 === 1) {
      dataChunks.push(Buffer.from([0]));
      dataOffset += 1;
    }
    return start;
  };

  const makePos = allocate(makeBytes);
  const modelPos = allocate(modelBytes);
  const modifyPos = allocate(dateBytes);
  const origPos = allocate(dateBytes);
  const createPos = allocate(dateBytes);

  const header = Buffer.from([0x4d, 0x4d, 0x00, 0x2a, 0x00, 0x00, 0x00, 0x08]);
  const ifd0Header = Buffer.alloc(2);
  ifd0Header.writeUInt16BE(ifd0Count, 0);
  const ifd0 = Buffer.concat([
    ifd0Header,
    ifdEntry(0x010f, 2, makeBytes.length, makePos),
    ifdEntry(0x0110, 2, modelBytes.length, modelPos),
    ifdEntry(0x0132, 2, dateBytes.length, modifyPos),
    ifdEntry(0x8769, 4, 1, exifIfdOffset),
    Buffer.alloc(4),
  ]);

  const exifHeader = Buffer.alloc(2);
  exifHeader.writeUInt16BE(exifCount, 0);
  const exifIfd = Buffer.concat([
    exifHeader,
    ifdEntry(0x9003, 2, dateBytes.length, origPos),
    ifdEntry(0x9004, 2, dateBytes.length, createPos),
    Buffer.alloc(4),
  ]);

  const tiff = Buffer.concat([header, ifd0, exifIfd, ...dataChunks]);
  const body = Buffer.concat([Buffer.from('Exif\0\0', 'latin1'), tiff]);
  const marker = Buffer.alloc(4);
  marker.writeUInt16BE(0xffe1, 0);
  marker.writeUInt16BE(body.length + 2, 2);
  return Buffer.concat([jpeg.subarray(0, 2), marker, body, jpeg.subarray(2)]);
}

function qtBox(type: string, body: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(body.length + 8, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, body]);
}

function quickTimeVideo(
  brand: 'isom' | 'qt  ',
  utcTimestampMs?: number,
): Buffer {
  const ftypBody = Buffer.alloc(12);
  ftypBody.write(brand, 0, 4, 'ascii');
  ftypBody.writeUInt32BE(brand === 'isom' ? 0x200 : 0, 4);
  ftypBody.write(brand, 8, 4, 'ascii');
  const ftyp = qtBox('ftyp', ftypBody);

  const mvhdBody = Buffer.alloc(100);
  if (utcTimestampMs !== undefined) {
    const qtSeconds = Math.floor(utcTimestampMs / 1000) + qtEpochOffsetSeconds;
    mvhdBody.writeUInt32BE(qtSeconds >>> 0, 4);
    mvhdBody.writeUInt32BE(qtSeconds >>> 0, 8);
  }
  mvhdBody.writeUInt32BE(1000, 12);
  mvhdBody.writeUInt32BE(1000, 16);
  mvhdBody.writeUInt32BE(0x0001_0000, 20);
  mvhdBody.writeUInt16BE(0x0100, 24);
  mvhdBody.writeUInt32BE(0x0001_0000, 36);
  mvhdBody.writeUInt32BE(0x0001_0000, 52);
  mvhdBody.writeUInt32BE(0x4000_0000, 68);
  mvhdBody.writeUInt32BE(1, 96);

  return Buffer.concat([ftyp, qtBox('moov', qtBox('mvhd', mvhdBody))]);
}

function mkvVideo(utcTimestampMs?: number): Buffer {
  const docType = Buffer.concat([
    Buffer.from([0x42, 0x82]),
    ebmlSize(8),
    Buffer.from('matroska', 'ascii'),
  ]);
  const ebml = Buffer.concat([
    Buffer.from([0x1a, 0x45, 0xdf, 0xa3]),
    ebmlSize(docType.length),
    docType,
  ]);
  const infoParts: Buffer[] = [
    Buffer.from([0x2a, 0xd7, 0xb1, 0x83, 0x0f, 0x42, 0x40]),
  ];
  if (utcTimestampMs !== undefined) {
    const matroskaEpochMs = Date.UTC(2001, 0, 1, 0, 0, 0);
    const ns = BigInt(utcTimestampMs - matroskaEpochMs) * 1_000_000n;
    const dateBytes = Buffer.alloc(8);
    dateBytes.writeBigInt64BE(ns, 0);
    infoParts.push(Buffer.from([0x44, 0x61, 0x88]), dateBytes);
  }
  const infoBody = Buffer.concat(infoParts);
  const info = Buffer.concat([
    Buffer.from([0x15, 0x49, 0xa9, 0x66]),
    ebmlSize(infoBody.length),
    infoBody,
  ]);
  const segment = Buffer.concat([
    Buffer.from([0x18, 0x53, 0x80, 0x67]),
    ebmlSize(info.length),
    info,
  ]);
  return Buffer.concat([ebml, segment]);
}

export function planChangeFiles(
  builder: PlanBuilder,
  options: PlanOptions,
): void {
  const { file, section } = builder;
  const windows = options.platform === 'win32';
  section(
    'change-files',
    'Scenarios for Change Files (Ctrl+M): mixed photos and videos with EXIF/QuickTime/Matroska dates, burst collisions, missing dates, TV episodes and regex names, Flat View subfolders, swap/chain renames, and OS attributes.',
  );

  file(
    'change-files/README.txt',
    [
      'Change Files (Ctrl+M) manual test scenarios:',
      '',
      '1. media-mixed/      Mixed JPG, MOV, MP4, PNG, WebP, and read-only MKV.',
      '                     Includes real EXIF/QuickTime/Matroska dates, two burst',
      '                     photos in the same second (test Auto-number duplicates),',
      '                     and a WhatsApp JPG with no EXIF date.',
      '                     Try: [media.date]--[media.time][.ext:lower]',
      '',
      '2. missing-dates/    WhatsApp-style photos, MP4, and screenshot with no EXIF.',
      '                     Try Dates -> Set to (+1 sec each) or From filename,',
      '                     then switch straight to Rename on the same files.',
      '',
      '3. episodes-regex/   TV episodes, underscores, brackets, and extensionless',
      '                     README (test [.ext], Find/Replace, regex $1/$2, Title Case).',
      '',
      '4. flat-folders/     Open in Flat View (Ctrl+B), mark all, press Ctrl+M.',
      '                     Try: [parent] - [media.date]--[media.time][.ext]',
      '                     or Counter with Per folder checked.',
      '',
      '5. chains-and-swaps/ Test 1->2->3 chain renames, swaps, case-only renames,',
      '                     and Undo.',
      '',
      '6. attributes/       Test tri-state Read-only, Hidden, System, Archive flags',
      '                     (or Executable on macOS/Linux).',
      '',
    ].join('\n'),
  );

  file(
    'change-files/media-mixed/IMG_8425.JPG',
    () => jpegWithExif('2026:10:23 07:02:45', 'Apple', 'iPhone 16 Pro'),
    { modified: new Date('2026-10-23T07:02:45Z') },
  );
  file(
    'change-files/media-mixed/IMG_8426.MOV',
    () => quickTimeVideo('qt  ', Date.UTC(2026, 9, 23, 6, 3, 34)),
    { modified: new Date('2026-10-23T07:03:34Z') },
  );
  file(
    'change-files/media-mixed/IMG_8427.JPG',
    () => jpegWithExif('2026:10:23 07:03:34', 'Apple', 'iPhone 16 Pro'),
    { modified: new Date('2026-10-23T07:03:34Z') },
  );
  file(
    'change-files/media-mixed/IMG_8428.JPG',
    () => jpegWithExif('2026:10:23 07:03:34', 'Apple', 'iPhone 16 Pro'),
    { modified: new Date('2026-10-23T07:03:34Z') },
  );
  file(
    'change-files/media-mixed/PXL_20261023_104540.mp4',
    () => quickTimeVideo('isom', Date.UTC(2026, 9, 23, 9, 45, 40)),
    { modified: new Date('2026-10-23T10:45:40Z') },
  );
  file('change-files/media-mixed/IMG-20261023-WA0003.jpg', () => sampleJpeg(), {
    modified: new Date('2026-10-25T18:00:00Z'),
  });
  file(
    'change-files/media-mixed/screen-recording.mkv',
    () => mkvVideo(Date.UTC(2026, 9, 23, 10, 0, 0)),
    { modified: new Date('2026-10-23T11:00:00Z') },
  );
  file(
    'change-files/media-mixed/export.png',
    () => png(32, 32, () => [60, 140, 220]),
    { modified: new Date('2026-10-24T12:00:00Z') },
  );
  file('change-files/media-mixed/photo.webp', () => sampleWebp(), {
    modified: new Date('2026-10-24T12:05:00Z'),
  });

  file('change-files/missing-dates/WA-001.jpg', () => sampleJpeg());
  file('change-files/missing-dates/WA-002.jpg', () => sampleJpeg());
  file('change-files/missing-dates/WA-003.jpg', () => sampleJpeg());
  file('change-files/missing-dates/WA-004.mp4', () => quickTimeVideo('isom'));
  file('change-files/missing-dates/Screenshot 2026-06-07 19-10-18.png', () =>
    png(32, 32, () => [200, 120, 60]),
  );

  file(
    'change-files/episodes-regex/Mob Psycho - 01 - Awakening [1080p].mkv',
    () => mkvVideo(),
  );
  file('change-files/episodes-regex/Mob Psycho - 02 - Doubts [1080p].mkv', () =>
    mkvVideo(),
  );
  file(
    'change-files/episodes-regex/Mob Psycho - 03 - Invitation [1080p].mkv',
    () => mkvVideo(),
  );
  file('change-files/episodes-regex/my_cool_vacation_photo_01.JPG', () =>
    sampleJpeg(),
  );
  file('change-files/episodes-regex/my_other_vacation_photo_02.JPG', () =>
    sampleJpeg(),
  );
  file('change-files/episodes-regex/Copy of notes (1).txt', 'Sample notes.\n');
  file('change-files/episodes-regex/README', 'No extension.\n');

  file(
    'change-files/flat-folders/Croatia/IMG_001.JPG',
    () => jpegWithExif('2026:08:14 16:22:05', 'Sony', 'ILCE-7M4'),
    { modified: new Date('2026-08-14T16:22:05Z') },
  );
  file(
    'change-files/flat-folders/Croatia/IMG_002.mp4',
    () => quickTimeVideo('isom', Date.UTC(2026, 7, 14, 14, 23, 11)),
    { modified: new Date('2026-08-14T16:23:11Z') },
  );
  file(
    'change-files/flat-folders/Italy/IMG_001.JPG',
    () => jpegWithExif('2026:08:20 09:15:00', 'Sony', 'ILCE-7M4'),
    { modified: new Date('2026-08-20T09:15:00Z') },
  );
  file(
    'change-files/flat-folders/Italy/IMG_002.MOV',
    () => quickTimeVideo('qt  ', Date.UTC(2026, 7, 20, 7, 16, 30)),
    { modified: new Date('2026-08-20T09:16:30Z') },
  );

  file('change-files/chains-and-swaps/1.txt', 'File one.\n');
  file('change-files/chains-and-swaps/2.txt', 'File two.\n');
  file('change-files/chains-and-swaps/3.txt', 'File three.\n');
  file('change-files/chains-and-swaps/alpha.txt', 'Alpha.\n');
  file('change-files/chains-and-swaps/beta.txt', 'Beta.\n');
  file('change-files/chains-and-swaps/UpperCase.JPG', () => sampleJpeg());

  file('change-files/attributes/normal.txt', 'Normal file.\n');
  file('change-files/attributes/locked.txt', 'Read-only file.\n', {
    readOnly: true,
  });
  file(
    'change-files/attributes/secret.txt',
    'Hidden file.\n',
    windows ? { hidden: true } : {},
  );
  file('change-files/attributes/locked-secret.txt', 'Read-only and hidden.\n', {
    readOnly: true,
    ...(windows ? { hidden: true } : {}),
  });
  file(
    'change-files/attributes/system-note.txt',
    'System file.\n',
    windows ? { system: true } : {},
  );
  file('change-files/attributes/script.sh', '#!/bin/sh\necho hi\n', {
    mode: 0o755,
  });
}
