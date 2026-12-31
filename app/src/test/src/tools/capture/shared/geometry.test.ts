import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  boxFromPoints,
  evenVideoCropFromViewport,
  mappedPhysicalCrop,
  popupPlacement,
  selectionFromPointer,
  sizeTipPlacement,
  validClientScreenBox,
} from '../../../../../tools/capture/shared/geometry';

suite('Capture selection geometry', () => {
  test('selects the entire screen on a click below threshold and draws a clamped rectangle on a drag', () => {
    const display = { width: 1920, height: 1080 };
    assert.deepStrictEqual(
      selectionFromPointer({ x: 400, y: 300 }, { x: 402, y: 301 }, display),
      { left: 0, top: 0, width: 1920, height: 1080 },
    );
    assert.deepStrictEqual(
      selectionFromPointer({ x: 500, y: 400 }, { x: 200, y: 100 }, display),
      { left: 200, top: 100, width: 300, height: 300 },
    );
    assert.deepStrictEqual(
      boxFromPoints({ x: -20, y: 1000 }, { x: 2500, y: 1200 }, display),
      { left: 0, top: 1000, width: 1920, height: 80 },
    );
  });

  test('computes native-DPI physical crops and even-dimension H.264 video crops', () => {
    const limit = { width: 2400, height: 1350 };
    const fullBox = { left: 0, top: 0, width: 2400, height: 1350 };
    assert.deepStrictEqual(
      mappedPhysicalCrop(
        { left: 10, top: 20, width: 101, height: 55 },
        { width: 1920, height: 1080 },
        fullBox,
        fullBox,
        limit,
      ),
      { x: 13, y: 25, width: 126, height: 69 },
    );
    const video = evenVideoCropFromViewport(
      { left: 10, top: 20, width: 101, height: 55 },
      { width: 1920, height: 1080 },
      limit,
    );
    assert.strictEqual(video.x % 2, 0);
    assert.strictEqual(video.y % 2, 0);
    assert.strictEqual(video.width % 2, 0);
    assert.strictEqual(video.height % 2, 0);
    assert.ok(video.x + video.width <= limit.width);
    assert.ok(video.y + video.height <= limit.height);
  });

  test('maps viewport selection coordinates through physical client-to-screen and monitor bounds at 125% DPI and offset work areas', () => {
    const monitor2560 = { left: 0, top: 0, width: 2560, height: 1440 };
    const frame2560 = { width: 2560, height: 1440 };
    assert.deepStrictEqual(
      mappedPhysicalCrop(
        { left: 100, top: 200, width: 400, height: 300 },
        { width: 2048, height: 1152 },
        monitor2560,
        monitor2560,
        frame2560,
      ),
      { x: 125, y: 250, width: 500, height: 375 },
    );

    const secondaryMonitor = {
      left: -2560,
      top: 200,
      width: 2560,
      height: 1440,
    };
    const offsetClient = {
      left: -2560,
      top: 260,
      width: 2560,
      height: 1380,
    };
    assert.deepStrictEqual(
      mappedPhysicalCrop(
        { left: 80, top: 100, width: 200, height: 100 },
        { width: 2048, height: 1104 },
        offsetClient,
        secondaryMonitor,
        frame2560,
      ),
      { x: 100, y: 185, width: 250, height: 125 },
    );

    const evenCrop = evenVideoCropFromViewport(
      { left: 101, top: 201, width: 399, height: 299 },
      { width: 2048, height: 1152 },
      frame2560,
    );
    assert.deepStrictEqual(evenCrop, {
      x: 126,
      y: 250,
      width: 500,
      height: 374,
    });

    const offsetVideoCrop = evenVideoCropFromViewport(
      { left: 80, top: 100, width: 200, height: 100 },
      { width: 2048, height: 1104 },
      frame2560,
      offsetClient,
      secondaryMonitor,
    );
    assert.deepStrictEqual(offsetVideoCrop, {
      x: 100,
      y: 184,
      width: 250,
      height: 126,
    });
  });

  test('places the action popup below, above, or inside a full-screen selection without leaving the viewport', () => {
    const viewport = { width: 1920, height: 1080 };
    const popup = { width: 260, height: 40 };

    assert.deepStrictEqual(
      popupPlacement(
        { left: 100, top: 100, width: 400, height: 200 },
        popup,
        viewport,
      ),
      { x: 240, y: 306 },
    );

    assert.deepStrictEqual(
      popupPlacement(
        { left: 100, top: 900, width: 400, height: 160 },
        popup,
        viewport,
      ),
      { x: 240, y: 854 },
    );

    assert.deepStrictEqual(
      popupPlacement(
        { left: 0, top: 0, width: 1920, height: 1080 },
        popup,
        viewport,
      ),
      { x: 1656, y: 1036 },
    );

    assert.deepStrictEqual(
      popupPlacement(
        { left: 0, top: 0, width: 1920, height: 1080 },
        popup,
        viewport,
        { x: 520, y: 340 },
      ),
      { x: 520, y: 340 },
    );

    assert.deepStrictEqual(
      popupPlacement(
        { left: 0, top: 0, width: 1920, height: 1080 },
        popup,
        viewport,
        { x: 1850, y: 1060 },
      ),
      { x: 1590, y: 1020 },
    );
  });

  test('places the dimension tooltip above a selection, clamps it inside the right edge, moves it below a tiny top-edge selection, and puts it inside tall top-edge selections', () => {
    const viewport = { width: 1920, height: 1080 };
    const tip = { width: 70, height: 24 };

    assert.deepStrictEqual(
      sizeTipPlacement(
        { left: 100, top: 150, width: 11, height: 5 },
        tip,
        viewport,
      ),
      { x: 100, y: 120 },
    );

    assert.deepStrictEqual(
      sizeTipPlacement(
        { left: 0, top: 150, width: 11, height: 5 },
        tip,
        viewport,
      ),
      { x: 4, y: 120 },
    );

    assert.deepStrictEqual(
      sizeTipPlacement(
        { left: 1905, top: 150, width: 11, height: 5 },
        tip,
        viewport,
      ),
      { x: 1846, y: 120 },
    );

    assert.deepStrictEqual(
      sizeTipPlacement(
        { left: 0, top: 10, width: 11, height: 5 },
        tip,
        viewport,
      ),
      { x: 4, y: 21 },
    );

    assert.deepStrictEqual(
      sizeTipPlacement(
        { left: 10, top: 10, width: 11, height: 5 },
        tip,
        viewport,
      ),
      { x: 10, y: 21 },
    );

    assert.deepStrictEqual(
      sizeTipPlacement(
        { left: 100, top: 1070, width: 11, height: 5 },
        tip,
        viewport,
      ),
      { x: 100, y: 1040 },
    );

    assert.deepStrictEqual(
      sizeTipPlacement(
        { left: 0, top: 0, width: 1920, height: 1080 },
        tip,
        viewport,
      ),
      { x: 4, y: 4 },
    );

    assert.deepStrictEqual(
      sizeTipPlacement({ left: 10, top: 10, width: 11, height: 5 }, tip, {
        width: 120,
        height: 40,
      }),
      { x: 14, y: 12 },
    );
  });

  test('falls back to monitorScreen on Wayland or when clientScreen is empty or does not intersect monitorScreen', () => {
    const monitor = { left: 1920, top: 0, width: 1920, height: 1080 };
    const waylandZero = { left: 0, top: 0, width: 1920, height: 1080 };
    const emptyInside = { left: 2000, top: 100, width: 0, height: 100 };
    const valid = { left: 1920, top: 20, width: 1920, height: 1060 };
    assert.deepStrictEqual(validClientScreenBox(valid, monitor, true), monitor);
    assert.deepStrictEqual(
      validClientScreenBox(waylandZero, monitor, false),
      monitor,
    );
    assert.deepStrictEqual(
      validClientScreenBox(emptyInside, monitor, false),
      monitor,
    );
    assert.deepStrictEqual(validClientScreenBox(valid, monitor, false), valid);
    assert.deepStrictEqual(
      validClientScreenBox(undefined, monitor, false),
      monitor,
    );
  });
});
