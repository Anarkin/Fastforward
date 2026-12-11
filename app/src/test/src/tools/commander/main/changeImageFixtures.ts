import * as fs from 'node:fs';
import type { Page } from '../../../../../shell/main/toolContract';
import {
  defaultImageConfig,
  type ImageConfig,
} from '../../../../../tools/commander/shared/imagePlan';
import type { CommanderToWebview } from '../../../../../tools/commander/shared/protocol';

const be16 = (value: number) => [value >> 8, value & 0xff];
const be32 = (value: number) => [
  (value >>> 24) & 0xff,
  (value >>> 16) & 0xff,
  (value >>> 8) & 0xff,
  value & 0xff,
];

export function syntheticJpeg(
  width: number,
  height: number,
  pad = 64,
): Uint8Array {
  return new Uint8Array([
    0xff,
    0xd8,
    0xff,
    0xe0,
    ...be16(16),
    0x4a,
    0x46,
    0x49,
    0x46,
    0x00,
    1,
    1,
    0,
    0,
    1,
    0,
    1,
    0,
    0,
    0xff,
    0xc0,
    ...be16(11),
    8,
    ...be16(height),
    ...be16(width),
    1,
    1,
    0x11,
    0,
    0xff,
    0xda,
    ...be16(8),
    1,
    1,
    0,
    0,
    63,
    0,
    ...Array.from({ length: pad }, (_, i) => (i * 13) & 0x7f),
    0xff,
    0xd9,
  ]);
}

export function syntheticPng(
  width: number,
  height: number,
  pad = 32,
): Uint8Array {
  return new Uint8Array([
    0x89,
    0x50,
    0x4e,
    0x47,
    0x0d,
    0x0a,
    0x1a,
    0x0a,
    ...be32(13),
    0x49,
    0x48,
    0x44,
    0x52,
    ...be32(width),
    ...be32(height),
    8,
    2,
    0,
    0,
    0,
    0,
    0,
    0,
    0,
    ...Array.from({ length: pad }, (_, i) => i & 0xff),
    0x00,
    0x00,
    0x00,
    0x00,
    0x49,
    0x45,
    0x4e,
    0x44,
    0xae,
    0x42,
    0x60,
    0x82,
  ]);
}

export function syntheticWebp(width: number, height: number): Uint8Array {
  const w = width - 1;
  const h = height - 1;
  const body = [
    0x57,
    0x45,
    0x42,
    0x50,
    0x56,
    0x50,
    0x38,
    0x58,
    0x0a,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    0x00,
    w & 0xff,
    (w >>> 8) & 0xff,
    (w >>> 16) & 0xff,
    h & 0xff,
    (h >>> 8) & 0xff,
    (h >>> 16) & 0xff,
  ];
  const riffSize = body.length;
  return new Uint8Array([
    0x52,
    0x49,
    0x46,
    0x46,
    riffSize & 0xff,
    (riffSize >>> 8) & 0xff,
    (riffSize >>> 16) & 0xff,
    (riffSize >>> 24) & 0xff,
    ...body,
  ]);
}

export function makeFakePage(
  onRender?: (
    message: Extract<CommanderToWebview, { type: 'changeImageRenderRequest' }>,
    page: Page,
  ) => void,
) {
  const sent: CommanderToWebview[] = [];
  const page: Page = {
    disposed: false,
    post: (envelope) => {
      if (envelope.type === 'tool' && envelope.tool === 'commander') {
        const msg = envelope.message;
        sent.push(msg);
        if (msg.type === 'changeImageRenderRequest') {
          onRender?.(msg, page);
        }
      }
    },
  };
  return { page, sent };
}

export function makeConfig(overrides: Partial<ImageConfig> = {}): ImageConfig {
  return { ...defaultImageConfig, ...overrides };
}

export function tempArtifacts(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter(
      (name) =>
        name.startsWith('.change-img-') ||
        name.startsWith('.saving-') ||
        name.includes('_exiftool_tmp'),
    );
}
