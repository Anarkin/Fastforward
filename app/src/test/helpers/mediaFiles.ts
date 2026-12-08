import { png } from '../../../scripts/playground/formats.mts';
import { images } from '../../../scripts/playground/gitImages.mts';

const qtEpochOffsetSeconds = 2_082_844_800;

function box(type: string, body: Buffer): Buffer {
  const header = Buffer.alloc(8);
  header.writeUInt32BE(body.length + 8, 0);
  header.write(type, 4, 4, 'ascii');
  return Buffer.concat([header, body]);
}

export function sampleJpeg(): Buffer {
  return Buffer.from(images.jpg[0], 'base64');
}

export function samplePng(): Buffer {
  return png(4, 4, () => [80, 140, 220]);
}

export function sampleWebp(): Buffer {
  return Buffer.from(images.webp[0], 'base64');
}

export function sampleQuickTimeVideo(
  brand: 'isom' | 'qt  ',
  utcTimestampMs?: number,
): Buffer {
  const ftypBody = Buffer.alloc(12);
  ftypBody.write(brand, 0, 4, 'ascii');
  ftypBody.writeUInt32BE(brand === 'isom' ? 0x200 : 0, 4);
  ftypBody.write(brand, 8, 4, 'ascii');
  const ftyp = box('ftyp', ftypBody);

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

  const moov = box('moov', box('mvhd', mvhdBody));
  return Buffer.concat([ftyp, moov]);
}

function ebmlSize(length: number): Buffer {
  return Buffer.from([0x80 | length]);
}

export function sampleMkv(utcTimestampMs?: number): Buffer {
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
