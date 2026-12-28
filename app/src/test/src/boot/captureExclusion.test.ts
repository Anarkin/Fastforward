import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import {
  CaptureOverlayExclusion,
  captureHideSettleMs,
  supportsWindowsCaptureExclusion,
  type CaptureOverlayWindow,
} from '../../../boot/captureExclusion';

const win10_2004 = '10.0.19041';

class FakeOverlay implements CaptureOverlayWindow {
  destroyed = false;
  visible = false;
  contentProtection = false;
  readonly calls: string[] = [];

  constructor(private readonly onShowProtection?: (enabled: boolean) => void) {}

  isDestroyed(): boolean {
    return this.destroyed;
  }

  isVisible(): boolean {
    return this.visible;
  }

  hide(): void {
    this.visible = false;
    this.calls.push('hide');
  }

  show(): void {
    this.visible = true;
    this.calls.push('show');
    this.onShowProtection?.(this.contentProtection);
  }

  setContentProtection(enable: boolean): void {
    this.contentProtection = enable;
    this.calls.push(`protect:${String(enable)}`);
  }
}

suite('Capture overlay exclusion from screen capture', () => {
  test('gates Windows capture exclusion on Windows 10 2004 (build 19041) and newer', () => {
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '10.0.19041'),
      true,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '10.0.19041.3803'),
      true,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '10.0.22631'),
      true,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '10.1.0'),
      true,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '11.0.0'),
      true,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '10.0.19040'),
      false,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '10.0.17763'),
      false,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '6.3.9600'),
      false,
    );
    assert.strictEqual(supportsWindowsCaptureExclusion('win32', ''), false);
    assert.strictEqual(
      supportsWindowsCaptureExclusion('win32', '10.0.abc'),
      false,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('darwin', '10.0.22631'),
      false,
    );
    assert.strictEqual(
      supportsWindowsCaptureExclusion('linux', '10.0.22631'),
      false,
    );
  });

  test('enables Electron content protection on Windows 10 2004+, keeps it when WDA_EXCLUDEFROMCAPTURE is verified after show, and skips hiding during capture', async () => {
    let affinity = 0;
    const overlay = new FakeOverlay((enabled) => {
      affinity = enabled ? 0x11 : 0;
    });
    const waits: number[] = [];
    const exclusion = new CaptureOverlayExclusion(
      'win32',
      () => affinity === 0x11,
      {
        release: win10_2004,
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      },
    );

    exclusion.protect(overlay);
    assert.strictEqual(overlay.contentProtection, true);
    assert.strictEqual(affinity, 0);

    overlay.show();
    assert.strictEqual(exclusion.verifyShown(overlay), true);
    assert.strictEqual(overlay.contentProtection, true);

    const hid = await exclusion.hideUnexcludedForCapture([overlay]);
    assert.strictEqual(hid, false);
    assert.strictEqual(overlay.visible, true);
    assert.deepStrictEqual(waits, []);

    const destroyed = new FakeOverlay();
    destroyed.destroyed = true;
    exclusion.protect(destroyed);
    assert.strictEqual(exclusion.verifyShown(destroyed), false);
    assert.deepStrictEqual(destroyed.calls, []);

    overlay.hide();
    overlay.show();
    assert.strictEqual(exclusion.verifyShown(overlay), true);
    assert.deepStrictEqual(overlay.calls, [
      'protect:true',
      'show',
      'hide',
      'show',
    ]);
  });

  test('never enables content protection on Windows builds older than 19041 even if GetWindowDisplayAffinity would echo 0x11, and always hides visible overlays before capture', async () => {
    const overlay = new FakeOverlay();
    let checked = 0;
    const waits: number[] = [];
    const exclusion = new CaptureOverlayExclusion(
      'win32',
      () => {
        checked += 1;
        return true;
      },
      {
        release: '10.0.17763',
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      },
    );

    exclusion.protect(overlay);
    overlay.show();
    assert.strictEqual(exclusion.verifyShown(overlay), false);
    assert.strictEqual(overlay.contentProtection, false);
    assert.strictEqual(checked, 0);

    const hid = await exclusion.hideUnexcludedForCapture([overlay]);
    assert.strictEqual(hid, true);
    assert.strictEqual(overlay.visible, false);
    assert.deepStrictEqual(waits, [captureHideSettleMs]);
    assert.strictEqual(checked, 0);
  });

  test('disables content protection once when Windows falls back away from WDA_EXCLUDEFROMCAPTURE and hides visible overlays before capture', async () => {
    let affinity = 0;
    const overlay = new FakeOverlay((enabled) => {
      affinity = enabled ? 0x01 : 0;
    });
    const waits: number[] = [];
    const exclusion = new CaptureOverlayExclusion(
      'win32',
      () => affinity === 0x11,
      {
        release: win10_2004,
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      },
    );

    exclusion.protect(overlay);
    overlay.show();
    assert.strictEqual(affinity, 0x01);
    assert.strictEqual(exclusion.verifyShown(overlay), false);
    assert.strictEqual(overlay.contentProtection, false);
    assert.deepStrictEqual(overlay.calls, [
      'protect:true',
      'show',
      'protect:false',
    ]);

    const hid = await exclusion.hideUnexcludedForCapture([overlay]);
    assert.strictEqual(hid, true);
    assert.strictEqual(overlay.visible, false);
    assert.deepStrictEqual(waits, [captureHideSettleMs]);
    assert.ok(captureHideSettleMs >= 40);

    overlay.show();
    assert.strictEqual(exclusion.verifyShown(overlay), false);
    assert.deepStrictEqual(overlay.calls, [
      'protect:true',
      'show',
      'protect:false',
      'hide',
      'show',
    ]);
  });

  test('checks live display affinity at capture time across every overlay window and hides any visible unexcluded overlay while skipping hidden, destroyed, or excluded ones', async () => {
    const excluded = new FakeOverlay();
    excluded.visible = true;
    const dropped = new FakeOverlay();
    dropped.visible = true;
    const extraVisible = new FakeOverlay();
    extraVisible.visible = true;
    const hidden = new FakeOverlay();
    hidden.visible = false;
    const destroyed = new FakeOverlay();
    destroyed.visible = true;
    destroyed.destroyed = true;

    let droppedAffinity = 0x11;
    const waits: number[] = [];
    const exclusion = new CaptureOverlayExclusion(
      'win32',
      (win) =>
        win === excluded || (win === dropped && droppedAffinity === 0x11),
      {
        release: win10_2004,
        wait: (ms) => {
          waits.push(ms);
          return Promise.resolve();
        },
      },
    );

    exclusion.protect(dropped);
    assert.strictEqual(exclusion.verifyShown(dropped), true);
    droppedAffinity = 0;

    const hid = await exclusion.hideUnexcludedForCapture([
      excluded,
      dropped,
      extraVisible,
      hidden,
      destroyed,
    ]);
    assert.strictEqual(hid, true);
    assert.strictEqual(excluded.visible, true);
    assert.strictEqual(dropped.visible, false);
    assert.strictEqual(extraVisible.visible, false);
    assert.strictEqual(hidden.calls.length, 0);
    assert.strictEqual(destroyed.calls.length, 0);
    assert.deepStrictEqual(waits, [captureHideSettleMs]);
  });

  test('never enables content protection on macOS or Linux and always hides visible overlays before capture', async () => {
    for (const platform of ['darwin', 'linux'] as const) {
      const overlay = new FakeOverlay();
      let checked = 0;
      const waits: number[] = [];
      const exclusion = new CaptureOverlayExclusion(
        platform,
        () => {
          checked += 1;
          return true;
        },
        {
          release: win10_2004,
          wait: (ms) => {
            waits.push(ms);
            return Promise.resolve();
          },
        },
      );

      exclusion.protect(overlay);
      overlay.show();
      assert.strictEqual(exclusion.verifyShown(overlay), false);
      assert.strictEqual(overlay.contentProtection, false);
      assert.strictEqual(checked, 0);

      const hid = await exclusion.hideUnexcludedForCapture([overlay]);
      assert.strictEqual(hid, true);
      assert.strictEqual(overlay.visible, false);
      assert.deepStrictEqual(waits, [captureHideSettleMs]);
      assert.strictEqual(checked, 0);
    }
  });
});
