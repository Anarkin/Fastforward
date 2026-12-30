import * as assert from 'node:assert';
import { suite, test } from 'vitest';
import type { GlobalHotkey } from '../../../../../lib/main/globalHotkey';
import { plainOf } from '../../../../../lib/shared/sentences';
import { strings } from '../../../../../lib/shared/strings';
import type { Notice } from '../../../../../shell/main/toolContract';
import {
  SizerTool,
  type PopupHandlers,
  type ResizeEvent,
  type ResizeResult,
  type SizerOverlay,
  type SizerPlatform,
  type WindowTarget,
} from '../../../../../tools/sizer/main/tool';
import type {
  SizerPillUpdate,
  SizerPopupInit,
} from '../../../../../tools/sizer/shared/protocol';
import type { SizerSettings } from '../../../../../tools/sizer/shared/settings';

function createHarness(options?: {
  readonly settings?: Partial<SizerSettings>;
  readonly target?: WindowTarget;
  readonly activeWindow?: () => Promise<WindowTarget | undefined>;
  readonly resizeResult?: ResizeResult;
  readonly hasPermission?: () => boolean;
  readonly requestPermission?: () => boolean;
  readonly bindOk?: boolean;
  readonly showPopupResult?: boolean;
}) {
  let settings: SizerSettings = {
    enabled: true,
    shortcut: 'Ctrl+Shift+Í',
    showSizeOnResize: true,
    unit: 'physical',
    sizes: ['800x600', '1600x900', '2560x1440'],
    ...options?.settings,
  };
  let boundShortcut: string | undefined;
  let triggerCallback: (() => void) | undefined;
  let resizeListener: ((event: ResizeEvent) => void) | undefined;
  let watchCount = 0;
  let popupData: SizerPopupInit | undefined;
  let popupHandlers: PopupHandlers | undefined;
  let pill: SizerPillUpdate | undefined;
  const resizedCalls: {
    readonly id: string;
    readonly physical: { readonly width: number; readonly height: number };
    readonly logical: { readonly width: number; readonly height: number };
  }[] = [];
  const notices: Notice[] = [];
  const logs: string[] = [];

  const target: WindowTarget = options?.target ?? {
    id: 'win-1',
    title: 'Browser',
    physical: { width: 1600, height: 900 },
    logical: { width: 1280, height: 720 },
    scaleFactor: 1.25,
    workAreaPhysical: { left: 0, top: 0, width: 1920, height: 1032 },
    workAreaLogical: { left: 0, top: 0, width: 1536, height: 826 },
  };

  const hotkey: GlobalHotkey = {
    bind: (shortcut, onPress) => {
      if (options?.bindOk === false) {
        boundShortcut = undefined;
        return Promise.resolve(false);
      }
      boundShortcut = shortcut;
      triggerCallback = onPress;
      return Promise.resolve(true);
    },
    unbind: () => {
      boundShortcut = undefined;
      triggerCallback = undefined;
      return Promise.resolve();
    },
    close: () => {
      boundShortcut = undefined;
      triggerCallback = undefined;
    },
  };

  const platform: SizerPlatform = {
    activeWindow: options?.activeWindow ?? (() => Promise.resolve(target)),
    resizeWindow: (id, metrics) => {
      resizedCalls.push({
        id,
        physical: metrics.physical,
        logical: metrics.logical,
      });
      return Promise.resolve(options?.resizeResult ?? 'ok');
    },
    startResizeWatch: (onEvent) => {
      watchCount += 1;
      resizeListener = onEvent;
      return () => {
        if (resizeListener === onEvent) {
          resizeListener = undefined;
        }
      };
    },
    ...(options?.hasPermission !== undefined && {
      hasPermission: options.hasPermission,
    }),
    ...(options?.requestPermission !== undefined && {
      requestPermission: options.requestPermission,
    }),
  };

  const overlay: SizerOverlay = {
    showPopup: (data, handlers) => {
      if (options?.showPopupResult === false) {
        return Promise.resolve(false);
      }
      popupData = data;
      popupHandlers = handlers;
      return Promise.resolve(true);
    },
    hidePopup: () => {
      popupData = undefined;
      popupHandlers = undefined;
    },
    showPill: (data) => {
      pill = data;
    },
    hidePill: () => {
      pill = undefined;
    },
    close: () => {
      popupData = undefined;
      popupHandlers = undefined;
      pill = undefined;
    },
  };

  const tool = new SizerTool({
    settings: () => settings,
    hotkey,
    defaultShortcut: 'Ctrl+Shift+Í',
    platform,
    overlay,
    log: {
      info: (line) => logs.push(line),
      warn: (line) => logs.push(line),
    },
  });
  tool.attach({
    notice: (notice) => notices.push(notice),
  });

  return {
    tool,
    notices,
    logs,
    resizedCalls,
    setSettings: (next: Partial<SizerSettings>) => {
      settings = { ...settings, ...next };
    },
    get boundShortcut() {
      return boundShortcut;
    },
    get watchCount() {
      return watchCount;
    },
    get watching() {
      return resizeListener !== undefined;
    },
    get popupData() {
      return popupData;
    },
    get popupHandlers() {
      return popupHandlers;
    },
    get pill() {
      return pill;
    },
    pressHotkey: () => triggerCallback?.(),
    emitResize: (event: ResizeEvent) => resizeListener?.(event),
  };
}

suite('SizerTool', () => {
  test('opens popup with physical and DPI-scaled metrics, resizes chosen preset, and hides popup', async () => {
    const h = createHarness();
    h.tool.start();
    await Promise.resolve();
    assert.strictEqual(h.boundShortcut, 'Ctrl+Shift+Í');
    assert.strictEqual(h.watching, true);

    await h.tool.trigger();
    assert.ok(h.popupData !== undefined);
    assert.strictEqual(h.popupData.targetTitle, 'Browser');
    assert.deepStrictEqual(h.popupData.physical, { width: 1600, height: 900 });
    assert.deepStrictEqual(h.popupData.logical, { width: 1280, height: 720 });
    assert.strictEqual(h.popupData.presets.length, 3);
    assert.strictEqual(h.popupData.presets[1]?.fitsWorkArea, true);
    assert.strictEqual(h.popupData.presets[2]?.fitsWorkArea, false);
    assert.strictEqual(h.popupData.presets[1]?.counterpartWidth, 1280);
    assert.strictEqual(h.popupData.presets[1]?.counterpartHeight, 720);

    h.popupHandlers?.onChoose(1);
    await Promise.resolve();
    assert.strictEqual(h.popupData, undefined);
    assert.deepStrictEqual(h.resizedCalls, [
      {
        id: 'win-1',
        physical: { width: 1600, height: 900 },
        logical: { width: 1280, height: 720 },
      },
    ]);

    h.tool.quit();
    assert.strictEqual(h.watching, false);
  });

  test('shows live resize pill only when enabled and showSizeOnResize are true and hides it while popup is open', async () => {
    const h = createHarness();
    h.tool.start();
    h.emitResize({
      kind: 'resize',
      physical: { width: 1600, height: 900 },
      logical: { width: 1280, height: 720 },
      scaleFactor: 1.25,
      anchorBox: { left: 100, top: 100, width: 1280, height: 720 },
      workArea: { left: 0, top: 0, width: 1536, height: 826 },
    });
    assert.deepStrictEqual(h.pill, {
      physical: { width: 1600, height: 900 },
      logical: { width: 1280, height: 720 },
      scaleFactor: 1.25,
    });

    h.emitResize({ kind: 'end' });
    assert.strictEqual(h.pill, undefined);

    h.setSettings({ showSizeOnResize: false });
    h.tool.reloadSettings();
    assert.strictEqual(h.watching, false);
    h.tool.quit();
  });

  test('does not prompt for Accessibility on startup, only when user explicitly triggers sizer', async () => {
    let prompts = 0;
    let allowed = false;
    const h = createHarness({
      hasPermission: () => allowed,
      requestPermission: () => {
        prompts += 1;
        return false;
      },
    });
    h.tool.start();
    assert.strictEqual(prompts, 0);
    assert.strictEqual(h.notices.length, 0);
    assert.strictEqual(h.watching, false);

    await h.tool.trigger();
    assert.strictEqual(prompts, 1);
    assert.strictEqual(h.notices.length, 1);
    assert.strictEqual(
      plainOf(h.notices[0].message),
      plainOf(strings.sizer.needsAccessibility),
    );

    allowed = true;
    await h.tool.trigger();
    assert.strictEqual(h.watching, true);
    assert.ok(h.popupData !== undefined);
    h.tool.quit();
  });

  test('notifies clearly when target window is elevated or fullscreen', async () => {
    const elevated = createHarness({ resizeResult: 'elevated' });
    elevated.tool.start();
    await elevated.tool.trigger();
    elevated.popupHandlers?.onChoose(0);
    await Promise.resolve();
    assert.strictEqual(elevated.notices.length, 1);
    assert.strictEqual(
      plainOf(elevated.notices[0].message),
      strings.sizer.elevatedWindow,
    );
    elevated.tool.quit();

    const fullScreen = createHarness({
      target: {
        id: 'win-fs',
        title: 'Full',
        physical: { width: 1920, height: 1080 },
        logical: { width: 1920, height: 1080 },
        scaleFactor: 1,
        workAreaPhysical: { left: 0, top: 0, width: 1920, height: 1032 },
        workAreaLogical: { left: 0, top: 0, width: 1920, height: 1032 },
        fullScreen: true,
      },
    });
    fullScreen.tool.start();
    await fullScreen.tool.trigger();
    assert.strictEqual(fullScreen.popupData, undefined);
    assert.strictEqual(
      plainOf(fullScreen.notices[0].message),
      strings.sizer.fullScreenWindow,
    );
    fullScreen.tool.quit();
  });

  test('closes an open popup on settings reload and clears active state if showing is aborted', async () => {
    const h = createHarness();
    h.tool.start();
    await h.tool.trigger();
    assert.ok(h.popupData !== undefined);
    h.tool.reloadSettings();
    assert.strictEqual(h.popupData, undefined);
    await h.tool.trigger();
    assert.ok(h.popupData !== undefined);
    h.tool.quit();

    const aborted = createHarness({ showPopupResult: false });
    aborted.tool.start();
    await aborted.tool.trigger();
    assert.strictEqual(aborted.popupData, undefined);
    await aborted.tool.trigger();
    assert.strictEqual(aborted.popupData, undefined);
    aborted.tool.quit();
  });

  test('does not open a stale popup if reloadSettings disables Sizer while activeWindow is in flight', async () => {
    const gate = Promise.withResolvers<WindowTarget | undefined>();
    const h = createHarness({ activeWindow: () => gate.promise });
    h.tool.start();
    const pending = h.tool.trigger();
    h.setSettings({ enabled: false });
    h.tool.reloadSettings();
    gate.resolve({
      id: 'win-1',
      title: 'Browser',
      physical: { width: 1600, height: 900 },
      logical: { width: 1280, height: 720 },
      scaleFactor: 1.25,
      workAreaPhysical: { left: 0, top: 0, width: 1920, height: 1032 },
      workAreaLogical: { left: 0, top: 0, width: 1536, height: 826 },
    });
    await pending;
    assert.strictEqual(h.popupData, undefined);
    h.tool.quit();
  });
});
