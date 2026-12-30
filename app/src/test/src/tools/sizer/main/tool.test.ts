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
import type {
  SizerSettings,
  SizerUnit,
} from '../../../../../tools/sizer/shared/settings';

function createHarness(options?: {
  readonly settings?: Partial<SizerSettings>;
  readonly target?: WindowTarget;
  readonly activeWindow?: () => Promise<WindowTarget | undefined>;
  readonly resizeResult?: ResizeResult;
  readonly hasPermission?: () => boolean;
  readonly requestPermission?: () => boolean;
  readonly bindOk?: boolean;
  readonly showPopupResult?: boolean;
  readonly showPopupGate?: () => Promise<boolean> | undefined;
  readonly focusWindow?: (id: string) => Promise<boolean>;
  readonly saveUnit?: (unit: SizerUnit) => Promise<void>;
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
  let showPopupCount = 0;
  let updatePopupCount = 0;
  let pill: SizerPillUpdate | undefined;
  const savedUnits: SizerUnit[] = [];
  const focusedIds: string[] = [];
  const orderLog: string[] = [];
  const resizedCalls: {
    readonly id: string;
    readonly unit: SizerUnit;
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
    activeWindow:
      options?.activeWindow ??
      (() => {
        orderLog.push('activeWindow');
        return Promise.resolve(target);
      }),
    focusWindow: (id) => {
      focusedIds.push(id);
      orderLog.push(`focus:${id}`);
      return options?.focusWindow !== undefined
        ? options.focusWindow(id)
        : Promise.resolve(true);
    },
    resizeWindow: (id, metrics, unit) => {
      orderLog.push(`resize:${id}`);
      resizedCalls.push({
        id,
        unit,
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
    showPopup: async (data, handlers) => {
      showPopupCount += 1;
      const gated = options?.showPopupGate?.();
      if (gated !== undefined) {
        const ok = await gated;
        if (!ok) {
          return false;
        }
      } else if (options?.showPopupResult === false) {
        return false;
      }
      popupData = data;
      popupHandlers = handlers;
      return true;
    },
    updatePopup: (data) => {
      updatePopupCount += 1;
      if (popupHandlers !== undefined) {
        popupData = data;
      }
    },
    hidePopup: () => {
      orderLog.push('hidePopup');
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
    saveUnit: (unit) => {
      savedUnits.push(unit);
      if (options?.saveUnit !== undefined) {
        return options.saveUnit(unit);
      }
      settings = { ...settings, unit };
      return Promise.resolve();
    },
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
    savedUnits,
    focusedIds,
    orderLog,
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
    get showPopupCount() {
      return showPopupCount;
    },
    get updatePopupCount() {
      return updatePopupCount;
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
    assert.deepStrictEqual(h.popupData.presets[1]?.physical, {
      width: 1600,
      height: 900,
    });
    assert.deepStrictEqual(h.popupData.presets[1]?.logical, {
      width: 1280,
      height: 720,
    });

    h.orderLog.length = 0;
    h.popupHandlers?.onChoose(1);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(h.popupData, undefined);
    assert.deepStrictEqual(h.orderLog, [
      'focus:win-1',
      'hidePopup',
      'resize:win-1',
    ]);
    assert.deepStrictEqual(h.resizedCalls, [
      {
        id: 'win-1',
        unit: 'physical',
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
    await new Promise((resolve) => setTimeout(resolve, 0));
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

  test('switches unit in place without reopening popup, persists setting, and resizes with the updated unit', async () => {
    const h = createHarness();
    h.tool.start();
    await h.tool.trigger();
    assert.strictEqual(h.showPopupCount, 1);
    assert.strictEqual(h.popupData?.unit, 'physical');
    assert.strictEqual(h.popupData?.presets[1]?.fitsWorkArea, true);
    assert.deepStrictEqual(h.popupData?.presets[1]?.physical, {
      width: 1600,
      height: 900,
    });
    assert.deepStrictEqual(h.popupData?.presets[1]?.logical, {
      width: 1280,
      height: 720,
    });

    h.popupHandlers?.onChangeUnit('physical');
    assert.deepStrictEqual(h.savedUnits, []);
    assert.strictEqual(h.updatePopupCount, 0);

    h.popupHandlers?.onChangeUnit('logical');
    await Promise.resolve();
    assert.strictEqual(h.showPopupCount, 1);
    assert.strictEqual(h.updatePopupCount, 1);
    assert.deepStrictEqual(h.savedUnits, ['logical']);
    assert.strictEqual(h.popupData?.unit, 'logical');
    assert.strictEqual(h.popupData?.presets[0]?.fitsWorkArea, true);
    assert.deepStrictEqual(h.popupData?.presets[0]?.physical, {
      width: 1000,
      height: 750,
    });
    assert.deepStrictEqual(h.popupData?.presets[0]?.logical, {
      width: 800,
      height: 600,
    });
    assert.strictEqual(h.popupData?.presets[1]?.fitsWorkArea, false);
    assert.deepStrictEqual(h.popupData?.presets[1]?.physical, {
      width: 2000,
      height: 1125,
    });
    assert.deepStrictEqual(h.popupData?.presets[1]?.logical, {
      width: 1600,
      height: 900,
    });

    const currentPopup = () => h.popupData;
    h.popupHandlers?.onChoose(0);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(currentPopup(), undefined);
    assert.deepStrictEqual(h.resizedCalls, [
      {
        id: 'win-1',
        unit: 'logical',
        physical: { width: 1000, height: 750 },
        logical: { width: 800, height: 600 },
      },
    ]);

    await h.tool.trigger();
    assert.strictEqual(currentPopup()?.unit, 'logical');
    h.tool.quit();
  });

  test('reverts open popup unit if persistence fails, keeps latest choice across overlapping saves, and reconciles reopened popups', async () => {
    const failed = createHarness({
      saveUnit: () => Promise.reject(new Error('disk full')),
    });
    failed.tool.start();
    await failed.tool.trigger();
    failed.popupHandlers?.onChangeUnit('logical');
    assert.strictEqual(failed.popupData?.unit, 'logical');
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(failed.popupData?.unit, 'physical');
    assert.strictEqual(failed.logs.length, 1);
    failed.tool.quit();

    const first = Promise.withResolvers<void>();
    const second = Promise.withResolvers<void>();
    let calls = 0;
    const overlapping = createHarness({
      saveUnit: (unit) => {
        calls += 1;
        if (calls === 1) {
          overlapping.setSettings({ unit });
          return first.promise;
        }
        return second.promise.then(() => {
          overlapping.setSettings({ unit });
        });
      },
    });
    overlapping.tool.start();
    await overlapping.tool.trigger();
    overlapping.popupHandlers?.onChangeUnit('logical');
    overlapping.popupHandlers?.onChangeUnit('physical');
    assert.strictEqual(overlapping.popupData?.unit, 'physical');
    const updatesBeforeFirst = overlapping.updatePopupCount;
    first.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(overlapping.popupData?.unit, 'physical');
    assert.strictEqual(overlapping.updatePopupCount, updatesBeforeFirst);
    second.resolve();
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(overlapping.popupData?.unit, 'physical');
    assert.strictEqual(overlapping.updatePopupCount, updatesBeforeFirst);
    overlapping.tool.quit();

    const saveAfterReopen = Promise.withResolvers<void>();
    const reopened = createHarness({
      saveUnit: (unit) => {
        reopened.setSettings({ unit });
        return saveAfterReopen.promise.catch((error: unknown) => {
          reopened.setSettings({ unit: 'physical' });
          throw error;
        });
      },
    });
    reopened.tool.start();
    await reopened.tool.trigger();
    reopened.popupHandlers?.onChangeUnit('logical');
    reopened.popupHandlers?.onCancel(false);
    await reopened.tool.trigger();
    assert.strictEqual(reopened.popupData?.unit, 'logical');
    saveAfterReopen.reject(new Error('rollback after reopen'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.strictEqual(reopened.popupData?.unit, 'physical');
    reopened.tool.quit();

    const saveDuringShow = Promise.withResolvers<void>();
    const showGate = Promise.withResolvers<boolean>();
    let showCalls = 0;
    const midShow = createHarness({
      showPopupGate: () => {
        showCalls += 1;
        return showCalls === 2 ? showGate.promise : undefined;
      },
      saveUnit: (unit) => {
        midShow.setSettings({ unit });
        return saveDuringShow.promise.catch((error: unknown) => {
          midShow.setSettings({ unit: 'physical' });
          throw error;
        });
      },
    });
    midShow.tool.start();
    await midShow.tool.trigger();
    midShow.popupHandlers?.onChangeUnit('logical');
    midShow.popupHandlers?.onCancel(false);
    const openingSecond = midShow.tool.trigger();
    await Promise.resolve();
    saveDuringShow.reject(new Error('rollback during showPopup'));
    await new Promise((resolve) => setTimeout(resolve, 0));
    showGate.resolve(true);
    await openingSecond;
    assert.strictEqual(midShow.popupData?.unit, 'physical');
    midShow.tool.quit();
  });

  test('restores target focus before hiding on cancel or shortcut toggle, skips focus restore on blur, and waits for in-flight close before reopening', async () => {
    const h = createHarness();
    h.tool.start();

    await h.tool.trigger();
    h.orderLog.length = 0;
    h.popupHandlers?.onCancel(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(h.orderLog, ['focus:win-1', 'hidePopup']);

    await h.tool.trigger();
    h.orderLog.length = 0;
    await h.tool.trigger();
    assert.deepStrictEqual(h.orderLog, ['focus:win-1', 'hidePopup']);

    await h.tool.trigger();
    h.orderLog.length = 0;
    h.popupHandlers?.onCancel(false);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(h.orderLog, ['hidePopup']);
    h.tool.quit();

    const focusGate = Promise.withResolvers<boolean>();
    const gated = createHarness({
      focusWindow: () => focusGate.promise,
    });
    gated.tool.start();
    await gated.tool.trigger();
    gated.orderLog.length = 0;
    gated.popupHandlers?.onCancel(true);
    const reopen = gated.tool.trigger();
    await Promise.resolve();
    assert.deepStrictEqual(gated.orderLog, ['focus:win-1']);
    focusGate.resolve(true);
    await reopen;
    assert.deepStrictEqual(gated.orderLog, [
      'focus:win-1',
      'hidePopup',
      'activeWindow',
    ]);
    assert.ok(gated.popupData !== undefined);
    gated.tool.quit();

    const showGate = Promise.withResolvers<boolean>();
    const cancellingOpen = createHarness({
      showPopupGate: () => showGate.promise,
    });
    cancellingOpen.tool.start();
    const opening = cancellingOpen.tool.trigger();
    await Promise.resolve();
    cancellingOpen.orderLog.length = 0;
    await cancellingOpen.tool.trigger();
    assert.deepStrictEqual(cancellingOpen.orderLog, ['hidePopup']);
    showGate.resolve(false);
    await opening;
    assert.strictEqual(cancellingOpen.popupData, undefined);
    cancellingOpen.tool.quit();

    const quitFocusGate = Promise.withResolvers<boolean>();
    const quitting = createHarness({
      focusWindow: () => quitFocusGate.promise,
    });
    quitting.tool.start();
    await quitting.tool.trigger();
    quitting.orderLog.length = 0;
    quitting.popupHandlers?.onCancel(true);
    quitting.tool.quit();
    quitFocusGate.resolve(true);
    await new Promise((resolve) => setTimeout(resolve, 0));
    assert.deepStrictEqual(quitting.orderLog, ['focus:win-1']);
  });
});
