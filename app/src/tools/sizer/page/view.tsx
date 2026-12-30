import {
  Fragment,
  useEffect,
  useEffectEvent,
  useLayoutEffect,
  useRef,
} from 'react';
import type { StoreApi } from 'zustand';
import './style.css';
import { Card } from '../../../lib/page/card';
import type { ContextMenuItem } from '../../../lib/page/contextMenuItem';
import { onMenuKeyDown, useMenuFocus } from '../../../lib/page/menuControls';
import { MenuItems } from '../../../lib/page/menuItems';
import { defaultScrolling } from '../../../lib/page/scrollSettings';
import { keyPressed } from '../../../lib/page/shortcuts';
import { clicked, digitTyped } from '../../../lib/shared/keymap';
import { strings } from '../../../lib/shared/strings';
import { isScaled, scalePercent } from '../shared/geometry';
import type { SizerBridge } from './bridge';
import { sizerKeymap } from './keymap';
import { useOverlayState, type SizerViewState } from './store';

function dimensionsText(
  physicalWidth: number,
  physicalHeight: number,
  logicalWidth: number,
  logicalHeight: number,
  scaleFactor: number,
): string {
  return isScaled(scaleFactor)
    ? strings.sizer.dimensionsDual(
        physicalWidth,
        physicalHeight,
        logicalWidth,
        logicalHeight,
        scalePercent(scaleFactor),
      )
    : strings.sizer.dimensionsUnscaled(physicalWidth, physicalHeight);
}

function AlignedDimensions({ text }: { readonly text: string }) {
  const parts = text.split(/(\d+ × \d+)/);
  return (
    <span className="sizer-dims">
      {parts.map((part, index) => {
        const pair = /^(\d+)( × )(\d+)$/.exec(part);
        if (pair === null) {
          return part;
        }
        return (
          <Fragment key={index}>
            <span className="sizer-dim">{pair[1]}</span>
            {pair[2]}
            <span className="sizer-dim">{pair[3]}</span>
          </Fragment>
        );
      })}
    </span>
  );
}

export function OverlayView({
  store,
  bridge,
}: {
  readonly store: StoreApi<SizerViewState>;
  readonly bridge: SizerBridge;
}) {
  const mode = useOverlayState(store, (state) => state.mode);
  const popup = useOverlayState(store, (state) => state.popup);
  const pill = useOverlayState(store, (state) => state.pill);
  const menu = useRef<HTMLDivElement>(null);
  const surface = useRef<HTMLDivElement>(null);
  const lastMeasured = useRef<{ width: number; height: number } | undefined>(
    undefined,
  );

  useEffect(() => {
    const stop = bridge.listen((message) => {
      store.getState().receive(message);
    });
    bridge.post({ type: 'ready' });
    return stop;
  }, [bridge, store]);

  useMenuFocus(menu, mode === 'popup');

  const onWindowKeyDown = useEffectEvent((event: KeyboardEvent) => {
    if (store.getState().mode !== 'popup') {
      return;
    }
    if (keyPressed(sizerKeymap.cancel, event) !== undefined) {
      event.preventDefault();
      store.getState().cancel(bridge.post);
      return;
    }
    if (keyPressed(sizerKeymap.pickPreset, event) !== undefined) {
      const digit = digitTyped(event);
      if (digit !== undefined && digit >= 1 && digit <= 9) {
        event.preventDefault();
        store.getState().choose(digit - 1, bridge.post);
      }
    }
  });

  useEffect(() => {
    window.addEventListener('keydown', onWindowKeyDown);
    return () => window.removeEventListener('keydown', onWindowKeyDown);
  }, []);

  const activeContent =
    mode === 'popup' ? popup : mode === 'pill' ? pill : undefined;

  const measureSurface = useEffectEvent(() => {
    const element = surface.current;
    if (element === null) {
      lastMeasured.current = undefined;
      return;
    }
    const box = element.getBoundingClientRect();
    const style = window.getComputedStyle(element);
    const borderX =
      (Number.parseFloat(style.borderLeftWidth) || 0) +
      (Number.parseFloat(style.borderRightWidth) || 0);
    const borderY =
      (Number.parseFloat(style.borderTopWidth) || 0) +
      (Number.parseFloat(style.borderBottomWidth) || 0);
    const width = Math.max(
      1,
      Math.ceil(Math.max(box.width, element.scrollWidth + borderX)),
    );
    const height = Math.max(
      1,
      Math.ceil(Math.max(box.height, element.scrollHeight + borderY)),
    );
    const prev = lastMeasured.current;
    if (prev === undefined || prev.width !== width || prev.height !== height) {
      lastMeasured.current = { width, height };
      bridge.post({ type: 'measured', width, height });
    }
  });

  useLayoutEffect(() => {
    if (activeContent === undefined) {
      lastMeasured.current = undefined;
      return;
    }
    measureSurface();
  }, [activeContent]);

  useEffect(() => {
    if (activeContent === undefined) {
      return undefined;
    }
    window.addEventListener('resize', measureSurface);
    return () => window.removeEventListener('resize', measureSurface);
  }, [activeContent]);

  if (mode === 'pill' && pill !== undefined) {
    return (
      <div className="sizer-root sizer-root-pill">
        <div ref={surface} className="sizer-measure">
          <Card
            kind="tip"
            className="sizer-pill"
            said={dimensionsText(
              pill.physical.width,
              pill.physical.height,
              pill.logical.width,
              pill.logical.height,
              pill.scaleFactor,
            )}
          />
        </div>
      </div>
    );
  }

  if (mode === 'popup' && popup !== undefined) {
    const presetItems: ContextMenuItem[] = popup.presets.map((preset) => {
      const label = dimensionsText(
        preset.physical.width,
        preset.physical.height,
        preset.logical.width,
        preset.logical.height,
        popup.scaleFactor,
      );
      return {
        label,
        content: <AlignedDimensions text={label} />,
        ...(preset.index < 9
          ? { details: [String(preset.index + 1)] }
          : { details: ['0'], detailsBlank: true }),
        ...(!preset.fitsWorkArea && {
          note: strings.sizer.presetExceedsScreen,
        }),
        onClick: () => store.getState().choose(preset.index, bridge.post),
      };
    });
    const unitItems: ContextMenuItem[] = [
      {
        label: strings.sizer.unitPhysical,
        checked: popup.unit === 'physical',
        onClick: () => store.getState().setUnit('physical', bridge.post),
      },
      {
        label: strings.sizer.unitLogical,
        checked: popup.unit === 'logical',
        onClick: () => store.getState().setUnit('logical', bridge.post),
      },
    ];

    return (
      <div
        className="sizer-root"
        onContextMenu={(event) => event.preventDefault()}
        onPointerDown={(event) => {
          if (clicked(sizerKeymap.cancel, event) !== undefined) {
            event.preventDefault();
            store.getState().cancel(bridge.post);
          }
        }}
      >
        <div
          ref={(element) => {
            menu.current = element;
            surface.current = element;
          }}
          className="menu context-menu scrolls sizer-popup"
          role="menu"
          aria-label={strings.sizer.title}
          onKeyDown={(event) =>
            onMenuKeyDown(event, () => store.getState().cancel(bridge.post))
          }
        >
          <div className="sizer-header">
            {popup.targetTitle !== '' && (
              <div className="sizer-target-title">{popup.targetTitle}</div>
            )}
            <div className="sizer-current">
              {dimensionsText(
                popup.physical.width,
                popup.physical.height,
                popup.logical.width,
                popup.logical.height,
                popup.scaleFactor,
              )}
            </div>
          </div>
          <div className="menu-separator" />
          {presetItems.length === 0 ? (
            <>
              <div className="sizer-empty">{strings.sizer.emptyPresets}</div>
              <div className="menu-separator" />
              <MenuItems
                items={unitItems}
                scrolling={defaultScrolling}
                onClose={() => undefined}
              />
            </>
          ) : (
            <MenuItems
              items={[...presetItems, { separator: true }, ...unitItems]}
              scrolling={defaultScrolling}
              onClose={() => undefined}
            />
          )}
        </div>
      </div>
    );
  }

  return null;
}
