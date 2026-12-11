import * as fs from 'node:fs';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import { openFolder, opened, page, right } from './commanderAppFixtures';

function concatBytes(...parts: (number[] | string)[]): Uint8Array {
  return new Uint8Array(
    parts.flatMap((part) =>
      typeof part === 'string'
        ? Array.from({ length: part.length }, (_, i) => part.charCodeAt(i))
        : part,
    ),
  );
}

export function twoFrameGif(): Uint8Array {
  const frame = concatBytes(
    [0x21, 0xf9, 0x04, 0x00, 0x0a, 0x00, 0x00, 0x00],
    [0x2c, 0, 0, 0, 0, 2, 0, 2, 0, 0],
    [0x02, 0x02, 0x4c, 0x01, 0x00],
  );
  return concatBytes(
    'GIF89a',
    [2, 0, 2, 0, 0x80, 0, 0],
    [255, 0, 0, 0, 0, 255],
    [...frame],
    [...frame],
    [0x3b],
  );
}

export function firstExifRecord(output: string): Record<string, unknown> {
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

export async function returnToOpened(): Promise<void> {
  const view = page.locator('.change-popup');
  for (let tries = 0; tries < 3 && (await view.isVisible()); tries++) {
    await page.keyboard.press('Escape');
    const closed = await view
      .waitFor({ state: 'detached', timeout: 1000 })
      .then(
        () => true,
        () => false,
      );
    if (closed) {
      break;
    }
  }
  const shownPath = await right().locator('.column-name').textContent();
  if (shownPath !== opened) {
    await openFolder('..', opened);
  }
}

export async function openImagesTab(resetForm: boolean): Promise<void> {
  const view = page.locator('.change-popup');
  await page.keyboard.press('Control+m');
  await view.waitFor();
  await waitFor(
    () =>
      page.evaluate(
        () =>
          document
            .querySelector('.change-popup')
            ?.contains(document.activeElement) === true,
      ),
    'Change Files dialog focused',
  );
  await page.keyboard.press('Control+Shift+Tab');
  await waitFor(
    async () =>
      (await view
        .locator('[role="tab"][aria-selected="true"]')
        .textContent()) === strings.commander.changeTabs.images,
    'Ctrl+Shift+Tab switched to Images tab',
  );
  await view.locator('.change-loading-badge').waitFor({ state: 'detached' });
  if (resetForm) {
    await view
      .locator('.menu-button-trigger', {
        hasText: strings.commander.changePresetsButton,
      })
      .click();
    await page
      .locator('.menu button', { hasText: strings.commander.changeResetForm })
      .click();
  }
}

export async function makeQuadrantImage(
  width: number,
  height: number,
  mimeType: 'image/jpeg' | 'image/png' | 'image/webp',
  options: {
    readonly quality?: number;
    readonly transparentRight?: boolean;
    readonly noisy?: boolean;
  } = {},
): Promise<Buffer> {
  const data = await page.evaluate(
    async ({ w, h, mime, quality, transparentRight, noisy }) => {
      const canvas = document.createElement('canvas');
      canvas.width = w;
      canvas.height = h;
      const ctx = canvas.getContext('2d');
      if (ctx === null) {
        throw new Error('no 2d context');
      }
      if (transparentRight) {
        ctx.clearRect(0, 0, w, h);
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(0, 0, Math.floor(w / 2), h);
      } else {
        const hw = Math.floor(w / 2);
        const hh = Math.floor(h / 2);
        ctx.fillStyle = '#ff0000';
        ctx.fillRect(0, 0, hw, hh);
        ctx.fillStyle = '#00ff00';
        ctx.fillRect(hw, 0, w - hw, hh);
        ctx.fillStyle = '#0000ff';
        ctx.fillRect(0, hh, hw, h - hh);
        ctx.fillStyle = '#ffff00';
        ctx.fillRect(hw, hh, w - hw, h - hh);
        if (noisy) {
          const img = ctx.getImageData(0, 0, w, h);
          let seed = 1337;
          for (let i = 0; i < img.data.length; i += 4) {
            seed = (seed * 1664525 + 1013904223) >>> 0;
            const delta = ((seed >>> 24) & 63) - 32;
            img.data[i] = Math.max(0, Math.min(255, img.data[i] + delta));
            img.data[i + 1] = Math.max(
              0,
              Math.min(255, img.data[i + 1] + delta),
            );
            img.data[i + 2] = Math.max(
              0,
              Math.min(255, img.data[i + 2] + delta),
            );
          }
          ctx.putImageData(img, 0, 0);
        }
      }
      const blob = await new Promise<Blob | null>((resolve) =>
        canvas.toBlob((out) => resolve(out), mime, quality),
      );
      if (blob === null) {
        throw new Error('encode failed');
      }
      return Array.from(new Uint8Array(await blob.arrayBuffer()));
    },
    {
      w: width,
      h: height,
      mime: mimeType,
      quality: options.quality,
      transparentRight: options.transparentRight === true,
      noisy: options.noisy === true,
    },
  );
  return Buffer.from(data);
}

export async function decodeImagePixels(
  filePath: string,
  mimeType: string,
): Promise<{
  readonly width: number;
  readonly height: number;
  readonly sample: (
    xRatio: number,
    yRatio: number,
  ) => readonly [number, number, number, number];
}> {
  const raw = [...fs.readFileSync(filePath)];
  const decoded = await page.evaluate(
    async ({ bytes, mime }) => {
      const blob = new Blob([new Uint8Array(bytes)], { type: mime });
      const bitmap = await createImageBitmap(blob);
      const canvas = document.createElement('canvas');
      canvas.width = bitmap.width;
      canvas.height = bitmap.height;
      const ctx = canvas.getContext('2d');
      if (ctx === null) {
        bitmap.close();
        throw new Error('no 2d context');
      }
      ctx.drawImage(bitmap, 0, 0);
      bitmap.close();
      const readAt = (xr: number, yr: number) => {
        const x = Math.min(
          canvas.width - 1,
          Math.max(0, Math.floor(canvas.width * xr)),
        );
        const y = Math.min(
          canvas.height - 1,
          Math.max(0, Math.floor(canvas.height * yr)),
        );
        const d = ctx.getImageData(x, y, 1, 1).data;
        return [d[0], d[1], d[2], d[3]] as const;
      };
      return {
        width: canvas.width,
        height: canvas.height,
        tl: readAt(0.25, 0.25),
        tr: readAt(0.75, 0.25),
        bl: readAt(0.25, 0.75),
        br: readAt(0.75, 0.75),
      };
    },
    { bytes: raw, mime: mimeType },
  );
  return {
    width: decoded.width,
    height: decoded.height,
    sample: (xr, yr) => {
      if (xr < 0.5 && yr < 0.5) return decoded.tl;
      if (xr >= 0.5 && yr < 0.5) return decoded.tr;
      if (xr < 0.5 && yr >= 0.5) return decoded.bl;
      return decoded.br;
    },
  };
}

export function leftoverTemps(dir: string): string[] {
  return fs
    .readdirSync(dir)
    .filter(
      (name) =>
        name.startsWith('.change-img-') ||
        name.startsWith('.saving-') ||
        name.includes('_exiftool_tmp'),
    );
}
