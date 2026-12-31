import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  clampedWindowOrigin,
  isScaled,
  metricsFromLogical,
  metricsFromPhysical,
  pillWindowBounds,
  popupWindowBounds,
  presetTargetMetrics,
  restoredResizeTarget,
  scalePercent,
} from '../../../../../tools/sizer/shared/geometry';

suite('sizer geometry', () => {
  test('converts between physical and logical metrics at 100%, 125%, 150%, and 200%', () => {
    assert.deepStrictEqual(
      metricsFromPhysical({ width: 1600, height: 900 }, 1.25),
      {
        physical: { width: 1600, height: 900 },
        logical: { width: 1280, height: 720 },
        scaleFactor: 1.25,
      },
    );
    assert.deepStrictEqual(
      metricsFromLogical({ width: 1280, height: 720 }, 2),
      {
        physical: { width: 2560, height: 1440 },
        logical: { width: 1280, height: 720 },
        scaleFactor: 2,
      },
    );
    assert.deepStrictEqual(
      presetTargetMetrics({ width: 1280, height: 720 }, 'physical', 1.25),
      {
        physical: { width: 1280, height: 720 },
        logical: { width: 1024, height: 576 },
        scaleFactor: 1.25,
      },
    );
    assert.deepStrictEqual(
      presetTargetMetrics({ width: 1280, height: 720 }, 'logical', 1.25),
      {
        physical: { width: 1600, height: 900 },
        logical: { width: 1280, height: 720 },
        scaleFactor: 1.25,
      },
    );
    assert.strictEqual(isScaled(1), false);
    assert.strictEqual(isScaled(1.25), true);
    assert.strictEqual(scalePercent(1.25), 125);
  });

  test('keeps window origin in place when it fits and clamps inside monitor work area when growing off-screen', () => {
    const workArea = { left: 0, top: 0, width: 1920, height: 1032 };
    assert.deepStrictEqual(
      clampedWindowOrigin(
        { x: 120, y: 80 },
        { width: 1280, height: 720 },
        workArea,
      ),
      { x: 120, y: 80 },
    );
    assert.deepStrictEqual(
      clampedWindowOrigin(
        { x: 900, y: 500 },
        { width: 1280, height: 720 },
        workArea,
      ),
      { x: 640, y: 312 },
    );
    assert.deepStrictEqual(
      clampedWindowOrigin(
        { x: -50, y: -20 },
        { width: 2560, height: 1440 },
        workArea,
      ),
      { x: 0, y: 0 },
    );
  });

  test('places popup near anchor and pill centered in window, both clamped inside work area', () => {
    const workArea = { left: 100, top: 40, width: 1200, height: 800 };
    assert.deepStrictEqual(
      popupWindowBounds(
        { x: 1250, y: 810 },
        { width: 260, height: 300 },
        workArea,
      ),
      { left: 1032, top: 532, width: 260, height: 300 },
    );
    assert.deepStrictEqual(
      popupWindowBounds(
        { x: 200, y: 200 },
        { width: 260, height: 2000 },
        workArea,
      ),
      { left: 200, top: 48, width: 260, height: 784 },
    );
    assert.deepStrictEqual(
      pillWindowBounds(
        { left: 200, top: 100, width: 800, height: 600 },
        { width: 220, height: 32 },
        workArea,
      ),
      { left: 490, top: 384, width: 220, height: 32 },
    );
  });

  test('anchors restored maximized or snapped windows to the initial monitor when SW_RESTORE moves them to another monitor', () => {
    const monitorB = { left: 1920, top: 0, width: 2560, height: 1440 };
    const workB = { left: 1920, top: 0, width: 2560, height: 1400 };
    const monitorA = { left: 0, top: 0, width: 1920, height: 1080 };
    const workA = { left: 0, top: 0, width: 1920, height: 1040 };
    const initial = {
      visible: { x: 1920, y: 0 },
      monitor: monitorB,
      workArea: workB,
    };
    const jumped = {
      visible: { x: 100, y: 100 },
      monitor: monitorA,
      workArea: workA,
    };
    assert.deepStrictEqual(restoredResizeTarget(initial, jumped, true), {
      origin: initial.visible,
      workArea: workB,
    });
    assert.deepStrictEqual(restoredResizeTarget(initial, jumped, false), {
      origin: jumped.visible,
      workArea: workA,
    });
    const stayed = {
      visible: { x: 2000, y: 80 },
      monitor: { ...monitorB },
      workArea: { ...workB },
    };
    assert.deepStrictEqual(restoredResizeTarget(initial, stayed, true), {
      origin: stayed.visible,
      workArea: workB,
    });
  });
});
