import * as assert from 'node:assert';
import * as fs from 'node:fs';
import * as path from 'node:path';
import { beforeEach, suite, test } from 'vitest';
import { strings } from '../../lib/shared/strings';
import { waitFor } from '../helpers/fixtures';
import {
  opened,
  profile,
  page,
  right,
  rowNames,
  select,
  sharedCommanderApp,
} from './commanderAppFixtures';
import { grayPng, withOrientation } from './images';
import { untilSettled } from './waits';
import { linesCount, linesShown, untilLines } from './commanderRows';
import {
  clickTile,
  selectedTile,
  tileNamed,
  tileNames,
  tileOf,
  tilesAcross,
  tilesCount,
  tilesShown,
} from './commanderTiles';

const storedThumbnails = (profileFolder: string): number => {
  const stored = path.join(profileFolder, 'Thumbnails');
  return fs.existsSync(stored)
    ? fs.readdirSync(stored).filter((name) => name.endsWith('.webp')).length
    : 0;
};

const thumbnailed = async () => {
  const shown = await right()
    .locator('.virtual-rows')
    .evaluate((list) => {
      const box = list.getBoundingClientRect();
      return { top: box.top, bottom: box.bottom };
    });
  return (await tilesShown(right()))
    .filter((tile) => tile.picture === 'thumbnail')
    .map((tile) => ({
      name: tile.name,
      inView: tile.top + tile.height > shown.top && tile.top < shown.bottom,
    }));
};

const shownThumbnailOf = async (name: string) => {
  const tile = await tileNamed(right(), name);
  return tile?.picture === 'thumbnail' ? tile.picturePixels : 0;
};

const thumbnailLookOf = async (name: string) => {
  const tile = await tileNamed(right(), name);
  if (tile?.picture !== 'thumbnail' || tile.pictureUrl === undefined) {
    return undefined;
  }
  const lights = await page.evaluate(async (url) => {
    const image = new Image();
    image.src = url;
    await image.decode();
    const { naturalWidth: width, naturalHeight: height } = image;
    const canvas = document.createElement('canvas');
    canvas.width = width;
    canvas.height = height;
    const context = canvas.getContext('2d');
    context?.drawImage(image, 0, 0);
    const light = (x: number, y: number) =>
      context?.getImageData(Math.floor(x), Math.floor(y), 1, 1).data[0] ?? 0;
    return {
      left: light(width / 4, height / 2),
      right: light((3 * width) / 4, height / 2),
      top: light(width / 2, height / 4),
      bottom: light(width / 2, (3 * height) / 4),
    };
  }, tile.pictureUrl);
  return {
    width: Math.round(tile.pictureWidth),
    height: Math.round(tile.pictureHeight),
    ...lights,
  };
};

const tileCount = () => tilesCount(right());

const layoutShown = async () =>
  (await right().locator('.commander-header').count()) > 0
    ? 'details'
    : (await tileCount()) > 0
      ? 'thumbnails'
      : undefined;

const thumbnailOf = async (name: string) => {
  const tile = await tileNamed(right(), name);
  return tile === undefined || tile.picture !== 'thumbnail'
    ? undefined
    : {
        width: Math.round(tile.pictureWidth),
        height: Math.round(tile.pictureHeight),
        pixels: tile.picturePixels,
        ratio: await page.evaluate(() => devicePixelRatio),
        complete: tile.picturePixels > 0,
      };
};

const place = async () => {
  const list = await right()
    .locator('.virtual-rows')
    .evaluate((element) => ({
      top: element.getBoundingClientRect().top,
      scrollTop: Math.round(element.scrollTop),
    }));
  return {
    scrollTop: list.scrollTop,
    first: (await tilesShown(right())).find((tile) => tile.top >= list.top - 1)
      ?.name,
  };
};

const selectedName = () => selectedTile(right());

const folderShown = () => right().locator('.column-name').textContent();

const startFromDetailsOfOpened = async () => {
  const tabs = page.locator('.tabs [role="tab"]');
  for (let count = await tabs.count(); count > 1; count--) {
    const tab = tabs.nth(count - 1);
    await tab.hover();
    await tab.locator('.tab-close').click();
    await waitFor(
      async () => (await tabs.count()) === count - 1,
      'a tab an earlier test left open closed',
    );
  }
  if ((await page.locator('.viewer').count()) > 0) {
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
  }
  await right().locator('.virtual-rows').focus();
  await page.keyboard.press('ControlOrMeta+1');
  await right().locator('.commander-header').waitFor();
  if ((await folderShown()) !== opened) {
    const field = page.locator('.prompt-input');
    await page.keyboard.press('Control+Shift+F6');
    await field.waitFor();
    await page.keyboard.type(opened);
    await page.keyboard.press('Enter');
    await field.waitFor({ state: 'detached' });
    await waitFor(
      async () => (await folderShown()) === opened,
      'the folder the tests start from',
    );
  }
  await untilLines(right());
};

suite('App commander', () => {
  sharedCommanderApp();
  beforeEach(startFromDetailsOfOpened);

  test('shows a side as thumbnails on Mod+2, each file and folder a tile of its icon, name, size and date, moving among them as on a grid, and as details again on Mod+1, for its tab only, another tab showing details', async () => {
    const tiles = path.join(opened, 'tiles');
    fs.mkdirSync(tiles);
    for (let index = 1; index <= 7; index++) {
      fs.writeFileSync(path.join(tiles, `t${index}.txt`), 'x'.repeat(index));
    }

    await select('tiles');
    await page.keyboard.press('Enter');
    await waitFor(
      async () => (await rowNames()).includes('t7.txt'),
      'the files of the folder',
    );
    assert.strictEqual(await layoutShown(), 'details');
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(
      async () => (await tileNames(right())).length === 8,
      'a tile for each file and the parent folder',
    );
    assert.strictEqual(await layoutShown(), 'thumbnails');
    assert.deepStrictEqual(await linesShown(right()), []);
    assert.strictEqual(await right().locator('.commander-header').count(), 0);
    assert.strictEqual(await right().locator('.commander-path').count(), 1);
    const third = await tileOf(right(), 't3.txt');
    assert.strictEqual(third.size, '3');
    assert.match(third.date, /^\d{4}-\d{2}-\d{2} \d{2}:\d{2}$/);
    await waitFor(
      async () =>
        ['system', 'generic'].includes(
          (await tileNamed(right(), 't3.txt'))?.picture ?? '',
        ),
      'the icon of the file',
    );

    const names = await tileNames(right());
    const columns = await tilesAcross(right());
    assert.ok(columns > 1 && columns < 8, String(columns));
    await page.keyboard.press('Home');
    await waitFor(
      async () => (await selectedTile(right())) === names[0],
      'the first tile, the keys going to the tiles once chosen from the menu',
    );
    await page.keyboard.press('ArrowRight');
    await waitFor(
      async () => (await selectedTile(right())) === names[1],
      'the tile on the right',
    );
    await page.keyboard.press('ArrowDown');
    await waitFor(
      async () => (await selectedTile(right())) === names[1 + columns],
      'the tile below',
    );
    await page.keyboard.press('ArrowLeft');
    await waitFor(
      async () => (await selectedTile(right())) === names[columns],
      'the tile on the left',
    );
    await page.keyboard.press('ArrowUp');
    await waitFor(
      async () => (await selectedTile(right())) === names[0],
      'the tile above',
    );
    await page.keyboard.press('End');
    await waitFor(
      async () => (await selectedTile(right())) === names.at(-1),
      'the last tile',
    );

    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(async () => (await tileCount()) === 0, 'the details again');
    assert.ok((await rowNames()).includes('t7.txt'));
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(
      async () => (await selectedTile(right())) === names.at(-1),
      'the thumbnails again, the last tile selected still',
    );

    await page.locator('.tab-add').click();
    await page
      .locator('.menu-item', { hasText: strings.tools.commander })
      .click();
    await waitFor(
      async () => (await page.locator('.tabs [role="tab"]').count()) === 2,
      'another commander tab',
    );
    await waitFor(
      async () =>
        (await layoutShown()) === 'details' && (await linesCount(right())) > 0,
      'the other tab showing details',
    );
    assert.strictEqual(await tileCount(), 0);
    await page.keyboard.press('ControlOrMeta+W');
    await waitFor(
      async () => (await page.locator('.tabs [role="tab"]').count()) === 1,
      'the other tab closed',
    );
    await waitFor(
      async () => (await selectedTile(right())) === names.at(-1),
      'the thumbnails of the first tab again, the last tile selected still',
    );
    assert.strictEqual(await layoutShown(), 'thumbnails');
    await clickTile(page, right());
    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(
      async () => (await tileCount()) === 0,
      'the details once more',
    );

    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await rowNames()).includes('notes.txt'),
      'the folder above',
    );
    fs.rmSync(tiles, { recursive: true });
    await waitFor(
      async () => !(await rowNames()).includes('tiles'),
      'the folder to be gone from the list',
    );
  });

  test('shows an image as a thumbnail of it fitted to its tile in pixels of the screen, a small one at its own size, an SVG drawn as it is, and the icon for other files', async () => {
    const pictures = path.join(opened, 'pictures');
    fs.mkdirSync(pictures);
    fs.writeFileSync(path.join(pictures, 'wide.png'), grayPng(600, 300));
    fs.writeFileSync(path.join(pictures, 'small.png'), grayPng(20, 10));
    fs.writeFileSync(path.join(pictures, 'tall.png'), grayPng(300, 600));
    fs.writeFileSync(
      path.join(pictures, 'logo.svg'),
      '<svg xmlns="http://www.w3.org/2000/svg" width="400" height="200"><rect width="400" height="200"/></svg>',
    );
    fs.writeFileSync(path.join(pictures, 'notes.txt'), 'notes');

    await select('pictures');
    await page.keyboard.press('Enter');
    await waitFor(
      async () => (await rowNames()).includes('wide.png'),
      'the files of the folder',
    );
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(
      async () => (await thumbnailOf('wide.png'))?.complete === true,
      'the thumbnail of the wide image',
    );
    const wide = await thumbnailOf('wide.png');
    assert.deepStrictEqual(
      { width: wide?.width, height: wide?.height },
      { width: 144, height: 72 },
    );
    assert.strictEqual(wide?.pixels, Math.round(144 * (wide?.ratio ?? 1)));
    await waitFor(
      async () => (await thumbnailOf('tall.png'))?.complete === true,
      'the thumbnail of the tall image',
    );
    const tall = await thumbnailOf('tall.png');
    assert.deepStrictEqual(
      { width: tall?.width, height: tall?.height },
      { width: 72, height: 144 },
    );
    assert.strictEqual(tall?.pixels, Math.round(72 * (tall?.ratio ?? 1)));
    await waitFor(
      async () => (await thumbnailOf('small.png'))?.complete === true,
      'the thumbnail of the small image',
    );
    const small = await thumbnailOf('small.png');
    assert.deepStrictEqual(
      { width: small?.width, height: small?.height },
      { width: 20, height: 10 },
    );
    await waitFor(
      async () => (await thumbnailOf('logo.svg'))?.complete === true,
      'the SVG drawn',
    );
    const logo = await thumbnailOf('logo.svg');
    assert.deepStrictEqual(
      { width: logo?.width, height: logo?.height },
      { width: 144, height: 72 },
    );
    await waitFor(
      async () =>
        ['system', 'generic'].includes(
          (await tileNamed(right(), 'notes.txt'))?.picture ?? '',
        ),
      'the icon of the text file, and no thumbnail',
    );

    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(async () => (await tileCount()) === 0, 'the details again');
    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await rowNames()).includes('notes.txt'),
      'the folder above',
    );
    fs.rmSync(pictures, { recursive: true });
    await waitFor(
      async () => !(await rowNames()).includes('pictures'),
      'the folder to be gone from the list',
    );
  });

  test('makes the thumbnails of the tiles in view only, so a folder of many images shows those on screen first, and those further down once scrolled to', async () => {
    const many = path.join(opened, 'many');
    fs.mkdirSync(many);
    const image = grayPng(600, 300);
    for (let index = 10; index < 70; index++) {
      fs.writeFileSync(path.join(many, `p${index}.png`), image);
    }
    await select('many');
    await page.keyboard.press('Enter');
    await waitFor(
      async () => (await rowNames()).includes('p10.png'),
      'the files of the folder',
    );
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(
      async () => (await thumbnailed()).some((each) => each.name === 'p10.png'),
      'the first thumbnails',
    );
    await new Promise((resolve) => setTimeout(resolve, 500));
    const first = await thumbnailed();
    assert.ok(first.length > 0 && first.length < 60, String(first.length));
    assert.ok(
      first.every((each) => each.inView),
      JSON.stringify(first.filter((each) => !each.inView)),
    );
    await page.keyboard.press('End');
    await waitFor(
      async () => (await thumbnailed()).some((each) => each.name === 'p69.png'),
      'the thumbnail of the last image once scrolled to',
    );

    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(async () => (await tileCount()) === 0, 'the details again');
    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await rowNames()).includes('notes.txt'),
      'the folder above',
    );
    fs.rmSync(many, { recursive: true });
    await waitFor(
      async () => !(await rowNames()).includes('many'),
      'the folder to be gone from the list',
    );
  });

  test('keeps a side shown as thumbnails scrolled where it was once a file viewed from it is closed, rather than moving its tiles', async () => {
    const scrolled = path.join(opened, 'scrolled');
    fs.mkdirSync(scrolled);
    const image = grayPng(600, 300);
    for (let index = 10; index < 50; index++) {
      fs.writeFileSync(path.join(scrolled, `s${index}.png`), image);
    }

    await select('scrolled');
    await page.keyboard.press('Enter');
    await waitFor(
      async () => (await rowNames()).includes('s10.png'),
      'the files of the folder',
    );
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(async () => (await tileCount()) > 0, 'the tiles');
    await page.keyboard.press('End');
    await page.keyboard.press('ArrowUp');
    const before = await untilSettled(
      place,
      'the tiles at rest scrolled down',
      {
        accepted: (seen) => seen.scrollTop > 0 && seen.first !== undefined,
      },
    );
    await page.keyboard.press('F3');
    await page.locator('.viewer').waitFor();
    await page.keyboard.press('Escape');
    await page.locator('.viewer').waitFor({ state: 'detached' });
    const after = await untilSettled(
      place,
      'the tiles at rest once the file viewed is closed',
      { accepted: (seen) => seen.first !== undefined },
    );
    assert.deepStrictEqual(after, before);
    const selectedBefore = await selectedName();
    await page.keyboard.press('ArrowLeft');
    await waitFor(
      async () => (await selectedName()) !== selectedBefore,
      'the keys to move among the tiles again',
    );

    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(async () => (await tileCount()) === 0, 'the details again');
    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await rowNames()).includes('notes.txt'),
      'the folder above',
    );
    fs.rmSync(scrolled, { recursive: true });
    await waitFor(
      async () => !(await rowNames()).includes('scrolled'),
      'the folder to be gone from the list',
    );
  });

  test('keeps the thumbnails it made in a folder of its own, showing one from there once the page starts again, without reading its image', async () => {
    const cached = path.join(opened, 'cached');
    fs.mkdirSync(cached);
    const wide = path.join(cached, 'wide.png');
    fs.writeFileSync(wide, grayPng(600, 300));
    const stored = path.join(profile, 'Thumbnails');
    const storedCount = () =>
      fs.existsSync(stored)
        ? fs.readdirSync(stored).filter((name) => name.endsWith('.webp')).length
        : 0;
    const storedBefore = storedCount();
    await select('cached');
    await page.keyboard.press('Enter');
    await waitFor(
      async () => (await rowNames()).includes('wide.png'),
      'the files of the folder',
    );
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(
      async () => (await shownThumbnailOf('wide.png')) > 0,
      'the thumbnail',
    );
    await waitFor(
      () => storedCount() > storedBefore,
      'the thumbnail of this image kept',
    );

    const { atimeMs, mtimeMs, size } = fs.statSync(wide);
    const junk = path.join(opened, 'junk.tmp');
    fs.writeFileSync(junk, Buffer.alloc(size, 7));
    fs.utimesSync(junk, atimeMs / 1000, mtimeMs / 1000);
    fs.renameSync(junk, wide);
    await page.reload();
    await waitFor(
      async () => (await tileCount()) > 0,
      'the files of the folder, as thumbnails still once the page starts again, as its tab keeps its layout',
    );
    await waitFor(
      async () => (await shownThumbnailOf('wide.png')) > 0,
      'the thumbnail kept, as the image no longer decodes',
    );

    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(async () => (await tileCount()) === 0, 'the details again');
    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await rowNames()).includes('notes.txt'),
      'the folder above',
    );
    fs.rmSync(cached, { recursive: true });
    await waitFor(
      async () => !(await rowNames()).includes('cached'),
      'the folder to be gone from the list',
    );
  });

  test('turns the thumbnail of a JPEG as its EXIF asks, decoding it at a fraction of its size', async () => {
    const jpegs = path.join(opened, 'jpegs');
    fs.mkdirSync(jpegs);
    const darkLeft = Buffer.from(
      await page.evaluate(async () => {
        const canvas = new OffscreenCanvas(600, 300);
        const context = canvas.getContext('2d');
        if (context === null) {
          return [];
        }
        context.fillStyle = '#ffffff';
        context.fillRect(0, 0, 600, 300);
        context.fillStyle = '#000000';
        context.fillRect(0, 0, 300, 300);
        const blob = await canvas.convertToBlob({
          type: 'image/jpeg',
          quality: 0.9,
        });
        return [...new Uint8Array(await blob.arrayBuffer())];
      }),
    );
    fs.writeFileSync(path.join(jpegs, 'photo.jpg'), darkLeft);
    fs.writeFileSync(
      path.join(jpegs, 'turned.jpg'),
      withOrientation(darkLeft, 6),
    );
    await select('jpegs');
    await page.keyboard.press('Enter');
    await waitFor(
      async () => (await rowNames()).includes('turned.jpg'),
      'the files of the folder',
    );
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(
      async () =>
        (await thumbnailLookOf('photo.jpg')) !== undefined &&
        (await thumbnailLookOf('turned.jpg')) !== undefined,
      'the thumbnails of the JPEGs',
    );
    const photo = await thumbnailLookOf('photo.jpg');
    assert.deepStrictEqual(
      { width: photo?.width, height: photo?.height },
      { width: 144, height: 72 },
    );
    assert.ok(
      (photo?.left ?? 255) < 60 && (photo?.right ?? 0) > 200,
      JSON.stringify(photo),
    );
    const turned = await thumbnailLookOf('turned.jpg');
    assert.deepStrictEqual(
      { width: turned?.width, height: turned?.height },
      { width: 72, height: 144 },
    );
    assert.ok(
      (turned?.top ?? 255) < 60 && (turned?.bottom ?? 0) > 200,
      JSON.stringify(turned),
    );

    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(async () => (await tileCount()) === 0, 'the details again');
    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await rowNames()).includes('notes.txt'),
      'the folder above',
    );
    fs.rmSync(jpegs, { recursive: true });
    await waitFor(
      async () => !(await rowNames()).includes('jpegs'),
      'the folder to be gone from the list',
    );
  });

  test('makes the thumbnails of every image of a folder shown as thumbnails in the background, not only those in view, without a scroll', async () => {
    const filled = path.join(opened, 'filled');
    fs.mkdirSync(filled);
    const image = grayPng(600, 300);
    for (let index = 100; index < 180; index++) {
      fs.writeFileSync(path.join(filled, `f${index}.png`), image);
    }
    const before = storedThumbnails(profile);

    await select('filled');
    await page.keyboard.press('Enter');
    await waitFor(
      async () => (await rowNames()).includes('f100.png'),
      'the files of the folder',
    );
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(
      () => storedThumbnails(profile) >= before + 80,
      'a thumbnail kept for every image of the folder',
    );

    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(async () => (await tileCount()) === 0, 'the details again');
    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await rowNames()).includes('notes.txt'),
      'the folder above',
    );
    fs.rmSync(filled, { recursive: true });
    await waitFor(
      async () => !(await rowNames()).includes('filled'),
      'the folder to be gone from the list',
    );
  });

  test('stops making the thumbnails of a folder in the background once the side shows its details', async () => {
    const stopped = path.join(opened, 'stopped');
    fs.mkdirSync(stopped);
    const image = grayPng(1200, 900);
    for (let index = 100; index < 500; index++) {
      fs.writeFileSync(path.join(stopped, `s${index}.png`), image);
    }
    const before = storedThumbnails(profile);

    await select('stopped');
    await page.keyboard.press('Enter');
    await waitFor(
      async () => (await rowNames()).includes('s100.png'),
      'the files of the folder',
    );
    await page.keyboard.press('ControlOrMeta+2');
    await waitFor(
      () => storedThumbnails(profile) >= before + 30,
      'the background filling to be under way',
    );
    await page.keyboard.press('ControlOrMeta+1');
    await waitFor(async () => (await tileCount()) === 0, 'the details again');
    await new Promise((resolve) => setTimeout(resolve, 300));
    const whenStopped = storedThumbnails(profile);
    await new Promise((resolve) => setTimeout(resolve, 1500));
    const later = storedThumbnails(profile);
    assert.ok(later <= whenStopped + 2, `${whenStopped} then ${later}`);
    assert.ok(later < before + 400, String(later - before));

    await page.keyboard.press('Backspace');
    await waitFor(
      async () => (await rowNames()).includes('notes.txt'),
      'the folder above',
    );
    fs.rmSync(stopped, { recursive: true });
    await waitFor(
      async () => !(await rowNames()).includes('stopped'),
      'the folder to be gone from the list',
    );
  });
});
