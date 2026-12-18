import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import { maxImageSize } from '../../../../../lib/shared/images';
import type { ChangeFileInfo } from '../../../../../tools/commander/shared/changeFiles';
import {
  changeImageRequestOf,
  changeImageUrl,
  computeTargetDimensions,
  configOfImagePreset,
  defaultImageConfig,
  imageConfigSchema,
  imagePresetSchema,
  isActionableImagePlanItem,
  maxImageCanvasSide,
  normalizeImagePreset,
  planImageChanges,
  sameImageConfig,
  storedImagePresetSchema,
  visualDimensionsOf,
  type ImageConfig,
} from '../../../../../tools/commander/shared/imagePlan';

function photo(
  relative: string,
  overrides: Partial<ChangeFileInfo> = {},
): ChangeFileInfo {
  const slash = Math.max(relative.lastIndexOf('/'), relative.lastIndexOf('\\'));
  const name = slash === -1 ? relative : relative.slice(slash + 1);
  return {
    relative,
    name,
    folder: false,
    size: 5_000_000,
    media: { writeKind: 'image', width: 4032, height: 3024 },
    ...overrides,
  };
}

function config(overrides: Partial<ImageConfig> = {}): ImageConfig {
  return { ...defaultImageConfig, ...overrides };
}

suite('Image planner', () => {
  test('swaps visual dimensions for EXIF orientations 5 through 8 and preserves 1 through 4', () => {
    for (const orientation of [undefined, 1, 2, 3, 4]) {
      assert.deepStrictEqual(
        visualDimensionsOf({
          writeKind: 'image',
          width: 4032,
          height: 3024,
          orientation,
        }),
        { width: 4032, height: 3024 },
      );
    }
    for (const orientation of [5, 6, 7, 8]) {
      assert.deepStrictEqual(
        visualDimensionsOf({
          writeKind: 'image',
          width: 4032,
          height: 3024,
          orientation,
        }),
        { width: 3024, height: 4032 },
      );
    }
    assert.strictEqual(visualDimensionsOf(undefined), undefined);
    assert.strictEqual(
      visualDimensionsOf({ writeKind: 'image', width: 0, height: 100 }),
      undefined,
    );
  });

  test('computes Fit dimensions for square bounds, panoramas, and ultra-thin images', () => {
    const square = config({ width: 4032, height: 4032, dontEnlarge: true });
    assert.deepStrictEqual(computeTargetDimensions(5712, 4284, square), {
      width: 4032,
      height: 3024,
    });
    assert.deepStrictEqual(computeTargetDimensions(4284, 5712, square), {
      width: 3024,
      height: 4032,
    });
    assert.deepStrictEqual(computeTargetDimensions(8064, 6048, square), {
      width: 4032,
      height: 3024,
    });
    assert.deepStrictEqual(computeTargetDimensions(4032, 3024, square), {
      width: 4032,
      height: 3024,
    });
    assert.deepStrictEqual(computeTargetDimensions(12000, 2000, square), {
      width: 4032,
      height: 672,
    });
    assert.deepStrictEqual(
      computeTargetDimensions(
        10000,
        1,
        config({ width: 100, height: 100, dontEnlarge: true }),
      ),
      { width: 100, height: 1 },
    );
  });

  test('respects ignoreOrientation for non-square Fit boxes', () => {
    const ignore = config({
      width: 1920,
      height: 1080,
      ignoreOrientation: true,
      dontEnlarge: true,
    });
    const strict = config({
      width: 1920,
      height: 1080,
      ignoreOrientation: false,
      dontEnlarge: true,
    });
    assert.deepStrictEqual(computeTargetDimensions(4032, 3024, ignore), {
      width: 1440,
      height: 1080,
    });
    assert.deepStrictEqual(computeTargetDimensions(3024, 4032, ignore), {
      width: 1080,
      height: 1440,
    });
    assert.deepStrictEqual(computeTargetDimensions(3024, 4032, strict), {
      width: 810,
      height: 1080,
    });
  });

  test('supports single-axis Fit bounds, upscaling toggle, Percent, and Keep size', () => {
    assert.deepStrictEqual(
      computeTargetDimensions(
        4000,
        2000,
        config({ width: 2000, height: undefined }),
      ),
      { width: 2000, height: 1000 },
    );
    assert.deepStrictEqual(
      computeTargetDimensions(
        4000,
        2000,
        config({ width: undefined, height: 500 }),
      ),
      { width: 1000, height: 500 },
    );
    assert.strictEqual(
      computeTargetDimensions(
        4000,
        2000,
        config({ width: undefined, height: undefined }),
      ),
      undefined,
    );
    assert.deepStrictEqual(
      computeTargetDimensions(
        800,
        600,
        config({ width: 1920, height: 1920, dontEnlarge: true }),
      ),
      { width: 800, height: 600 },
    );
    assert.deepStrictEqual(
      computeTargetDimensions(
        800,
        600,
        config({ width: 1920, height: 1920, dontEnlarge: false }),
      ),
      { width: 1920, height: 1440 },
    );
    assert.deepStrictEqual(
      computeTargetDimensions(
        4000,
        3000,
        config({ mode: 'percent', percent: 50 }),
      ),
      { width: 2000, height: 1500 },
    );
    assert.deepStrictEqual(
      computeTargetDimensions(10, 10, config({ mode: 'percent', percent: 1 })),
      { width: 1, height: 1 },
    );
    assert.deepStrictEqual(
      computeTargetDimensions(4032, 3024, config({ mode: 'keepSize' })),
      { width: 4032, height: 3024 },
    );
    assert.strictEqual(
      computeTargetDimensions(
        8000,
        6000,
        config({ mode: 'percent', percent: 400 }),
      ),
      undefined,
    );
    assert.strictEqual(
      computeTargetDimensions(
        maxImageCanvasSide + 1,
        100,
        config({ mode: 'keepSize' }),
      ),
      undefined,
    );
  });

  test('plans an iPhone photo batch with shrink, re-encode, rotated portrait, unchanged PNG, and skipped non-images', () => {
    const items = [
      photo('big.jpg', {
        media: { writeKind: 'image', width: 5712, height: 4284 },
      }),
      photo('fit.jpg', {
        media: { writeKind: 'image', width: 4032, height: 3024 },
      }),
      photo('portrait.JPG', {
        media: {
          writeKind: 'image',
          width: 5712,
          height: 4284,
          orientation: 6,
        },
      }),
      photo('screen.png', {
        media: { writeKind: 'image', width: 1200, height: 800 },
      }),
      photo('icon.bmp', {
        media: { writeKind: 'none', width: 256, height: 256 },
      }),
      photo('clip.mov', {
        media: { writeKind: 'video', width: 1920, height: 1080 },
      }),
      photo('sub', { folder: true, size: undefined, media: undefined }),
      photo('link.jpg', { symlink: true }),
      photo('raw.heic', {
        media: { writeKind: 'image', width: 4032, height: 3024 },
      }),
      photo('anim.gif', {
        media: { writeKind: 'image', width: 400, height: 300, animated: true },
      }),
      photo('huge.jpg', { size: maxImageSize + 1 }),
    ];

    const plan = planImageChanges(
      items,
      config({
        mode: 'fit',
        width: 4032,
        height: 4032,
        quality: 66,
        format: 'keep',
        outputMode: 'overwrite',
      }),
      'win32',
      false,
    );

    assert.strictEqual(plan.items[0]?.status, 'process');
    assert.deepStrictEqual(plan.items[0]?.targetSize, {
      width: 4032,
      height: 3024,
    });
    assert.strictEqual(plan.items[0]?.targetMime, 'image/jpeg');
    assert.strictEqual(plan.items[0]?.targetRelative, 'big.jpg');

    assert.strictEqual(plan.items[1]?.status, 'reencode');
    assert.deepStrictEqual(plan.items[1]?.targetSize, {
      width: 4032,
      height: 3024,
    });

    assert.strictEqual(plan.items[2]?.status, 'process');
    assert.deepStrictEqual(plan.items[2]?.sourceSize, {
      width: 4284,
      height: 5712,
    });
    assert.deepStrictEqual(plan.items[2]?.targetSize, {
      width: 3024,
      height: 4032,
    });
    assert.strictEqual(plan.items[2]?.targetName, 'portrait.JPG');

    assert.strictEqual(plan.items[3]?.status, 'unchanged');
    assert.strictEqual(plan.items[4]?.status, 'unchanged');
    assert.strictEqual(plan.items[5]?.status, 'unsupported');
    assert.strictEqual(plan.items[6]?.status, 'folder');
    assert.strictEqual(plan.items[7]?.status, 'symlink');
    assert.strictEqual(plan.items[8]?.status, 'unsupported');
    assert.strictEqual(plan.items[9]?.status, 'animated');
    assert.strictEqual(plan.items[10]?.status, 'tooLarge');

    assert.strictEqual(plan.processCount, 3);
    assert.strictEqual(plan.skippedCount, 8);
    assert.strictEqual(plan.errorCount, 0);
    assert.strictEqual(plan.items.filter(isActionableImagePlanItem).length, 3);
  });

  test('handles format conversion, fallback JPEG for static GIF/AVIF, and copy mode suffixes', () => {
    const items = [
      photo('shot.png', {
        media: { writeKind: 'image', width: 1200, height: 800 },
      }),
      photo('still.gif', {
        media: { writeKind: 'image', width: 400, height: 300 },
      }),
      photo('modern.avif', {
        media: { writeKind: 'image', width: 800, height: 600 },
      }),
      photo('sub\\a.b.jpeg', {
        media: { writeKind: 'image', width: 800, height: 600 },
      }),
    ];

    const keepCopy = planImageChanges(
      items,
      config({ format: 'keep', outputMode: 'copy', suffix: '-resized' }),
      'win32',
      false,
    );
    assert.strictEqual(keepCopy.items[0]?.targetRelative, 'shot-resized.png');
    assert.strictEqual(keepCopy.items[0]?.status, 'process');
    assert.strictEqual(keepCopy.items[1]?.targetRelative, 'still-resized.jpg');
    assert.strictEqual(keepCopy.items[1]?.targetMime, 'image/jpeg');
    assert.strictEqual(keepCopy.items[2]?.targetRelative, 'modern-resized.jpg');
    assert.strictEqual(
      keepCopy.items[3]?.targetRelative,
      'sub\\a.b-resized.jpeg',
    );

    const toWebp = planImageChanges(
      [items[0]],
      config({ format: 'webp', outputMode: 'overwrite' }),
      'linux',
      false,
    );
    assert.strictEqual(toWebp.items[0]?.status, 'process');
    assert.strictEqual(toWebp.items[0]?.targetName, 'shot.webp');
    assert.strictEqual(toWebp.items[0]?.targetMime, 'image/webp');
  });

  test('detects intra-batch and on-disk collisions with platform case rules', () => {
    const batch = [
      photo('Photo.png', {
        media: { writeKind: 'image', width: 1000, height: 800 },
      }),
      photo('photo.jpg', {
        media: { writeKind: 'image', width: 1000, height: 800 },
      }),
    ];
    const winPlan = planImageChanges(
      batch,
      config({ format: 'jpeg', outputMode: 'overwrite' }),
      'win32',
      false,
    );
    assert.strictEqual(winPlan.items[0]?.status, 'duplicate');
    assert.strictEqual(winPlan.items[1]?.status, 'duplicate');
    assert.strictEqual(winPlan.errorCount, 2);

    const linuxPlan = planImageChanges(
      batch,
      config({ format: 'jpeg', outputMode: 'overwrite' }),
      'linux',
      false,
    );
    assert.strictEqual(linuxPlan.items[0]?.status, 'process');
    assert.strictEqual(linuxPlan.items[1]?.status, 'reencode');
    assert.strictEqual(linuxPlan.errorCount, 0);

    const existing = new Set(['photo-resized.jpg', 'photo.jpg']);
    const copyPlan = planImageChanges(
      [photo('Photo.jpg')],
      config({ outputMode: 'copy', suffix: '-resized' }),
      'win32',
      false,
      existing,
    );
    assert.strictEqual(copyPlan.items[0]?.status, 'exists');
    assert.strictEqual(copyPlan.errorCount, 1);

    const overwriteSelf = planImageChanges(
      [photo('Photo.jpg')],
      config({ outputMode: 'overwrite', format: 'keep' }),
      'win32',
      false,
      existing,
    );
    assert.strictEqual(overwriteSelf.items[0]?.status, 'reencode');
    assert.strictEqual(overwriteSelf.errorCount, 0);
  });

  test('flags empty or illegal copy suffixes and invalid sizes as errors', () => {
    const emptySuffix = planImageChanges(
      [photo('a.jpg')],
      config({ outputMode: 'copy', suffix: '' }),
      'win32',
      false,
    );
    assert.strictEqual(emptySuffix.items[0]?.status, 'invalidSuffix');
    assert.strictEqual(emptySuffix.errorCount, 1);

    const badSuffix = planImageChanges(
      [photo('a.jpg')],
      config({ outputMode: 'copy', suffix: '/bad' }),
      'win32',
      false,
    );
    assert.strictEqual(badSuffix.items[0]?.status, 'invalidSuffix');

    const badSize = planImageChanges(
      [photo('a.jpg')],
      config({ mode: 'fit', width: undefined, height: undefined }),
      'win32',
      false,
    );
    assert.strictEqual(badSize.items[0]?.status, 'invalidSize');
    assert.strictEqual(badSize.errorCount, 1);
  });

  test('shows loading status while media metadata is still being inspected', () => {
    const pending = planImageChanges(
      [
        photo('a.jpg', {
          media: { writeKind: 'image', width: 4000, height: 3000 },
        }),
        photo('b.bmp', {
          media: { writeKind: 'none', width: 400, height: 300 },
        }),
      ],
      config({ width: 200, height: 200 }),
      'win32',
      true,
    );
    assert.strictEqual(pending.items[0]?.status, 'loading');
    assert.strictEqual(pending.items[1]?.status, 'process');
    assert.strictEqual(pending.loadingCount, 1);
    assert.strictEqual(pending.processCount, 1);

    const areaCap = computeTargetDimensions(
      12000,
      12000,
      config({ mode: 'keepSize' }),
    );
    assert.strictEqual(areaCap, undefined);

    const bigBmp = planImageChanges(
      [
        photo('huge.bmp', {
          media: { writeKind: 'none', width: 10000, height: 10000 },
        }),
      ],
      config({ mode: 'keepSize' }),
      'win32',
      false,
    );
    assert.strictEqual(bigBmp.items[0]?.status, 'invalidSize');

    const longSuffix = planImageChanges(
      [photo('a.jpg')],
      config({ outputMode: 'copy', suffix: 'x'.repeat(121) }),
      'win32',
      false,
    );
    assert.strictEqual(longSuffix.items[0]?.status, 'invalidSuffix');

    const missingAfterLoad = planImageChanges(
      [photo('a.jpg', { media: { writeKind: 'image' } })],
      config(),
      'win32',
      false,
    );
    assert.strictEqual(missingAfterLoad.items[0]?.status, 'unsupported');
  });

  test('decodes, normalizes, and compares image configs, presets, and scoped URLs', () => {
    const raw = storedImagePresetSchema.decode({
      name: '  iPhone 4K  ',
      mode: 'fit',
      width: 4032,
      height: 4032,
      quality: 66,
    });
    assert.ok(raw !== undefined);
    const normalized = normalizeImagePreset(raw);
    assert.strictEqual(normalized.name, 'iPhone 4K');
    assert.strictEqual(normalized.quality, 66);
    assert.strictEqual(normalized.dontEnlarge, true);
    assert.strictEqual(normalized.keepMetadata, true);
    assert.strictEqual(normalized.keepDates, true);
    assert.strictEqual(
      sameImageConfig(configOfImagePreset(normalized), config({ quality: 66 })),
      true,
    );
    assert.strictEqual(
      sameImageConfig(configOfImagePreset(normalized), config({ quality: 85 })),
      false,
    );
    assert.strictEqual(
      sameImageConfig(
        config({ mode: 'percent', percent: 50, width: 1000, suffix: '-a' }),
        config({ mode: 'percent', percent: 50, width: 4032, suffix: '-b' }),
      ),
      true,
    );
    assert.strictEqual(
      sameImageConfig(
        config({ format: 'png', quality: 50 }),
        config({ format: 'png', quality: 95 }),
      ),
      true,
    );

    const widthOnlyRaw = storedImagePresetSchema.decode({
      name: 'Width Only',
      width: 1920,
    });
    assert.ok(widthOnlyRaw !== undefined);
    const widthOnly = normalizeImagePreset(widthOnlyRaw);
    assert.strictEqual(widthOnly.width, 1920);
    assert.strictEqual(widthOnly.height, undefined);

    const neitherRaw = storedImagePresetSchema.decode({ name: 'Defaults' });
    assert.ok(neitherRaw !== undefined);
    const neither = normalizeImagePreset(neitherRaw);
    assert.strictEqual(neither.width, 4032);
    assert.strictEqual(neither.height, 4032);

    assert.strictEqual(
      imageConfigSchema.decode({ ...config(), width: 'bad' }),
      undefined,
    );

    const encoded = imageConfigSchema.encode(
      config({ width: 1920, height: undefined }),
    );
    const roundTripped = imageConfigSchema.decode(encoded);
    assert.deepStrictEqual(
      roundTripped,
      config({ width: 1920, height: undefined }),
    );

    assert.strictEqual(
      storedImagePresetSchema.decode({ name: '   ', mode: 'fit' }),
      undefined,
    );
    assert.strictEqual(
      storedImagePresetSchema.decode({ name: 'Bad', quality: 101 }),
      undefined,
    );
    assert.strictEqual(
      imageConfigSchema.decode({
        ...defaultImageConfig,
        mode: 'fit',
        width: undefined,
        height: undefined,
      }),
      undefined,
    );
    assert.strictEqual(
      imagePresetSchema.decode({
        name: 'Empty fit',
        ...defaultImageConfig,
        mode: 'fit',
        width: undefined,
        height: undefined,
      }),
      undefined,
    );

    const url = new URL(`app://host${changeImageUrl('tab-1', 'tok-abc')}`);
    assert.deepStrictEqual(changeImageRequestOf(url), {
      tab: 'tab-1',
      token: 'tok-abc',
    });
    assert.strictEqual(
      changeImageRequestOf(new URL('app://host/other?tab=1&token=2')),
      undefined,
    );
    assert.strictEqual(
      changeImageRequestOf(new URL('app://host/commander-change-image?tab=1')),
      undefined,
    );
  });
});
