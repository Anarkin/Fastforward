import { useEffect, useRef } from 'react';
import { ToolIcon } from '../../lib/page/icons';
import { afterPaint } from '../../lib/page/afterPaint';
import { watchScheme } from '../../lib/page/colorScheme';
import { groundUnder } from '../../components/cells/page/cellLook';
import { cssOf } from '../../components/cells/page/cellColors';
import {
  gpuDevice,
  gpuRefused,
  watchGpu,
} from '../../components/cells/page/gpuDevice';
import { badgeImageOf } from './badgeImage';
import { soleToolOf } from './selectors';
import { useShell, useShellActions } from './store';

export interface BadgeGpu {
  readonly device: () => unknown;
  readonly refused: () => boolean;
  readonly watch: (listener: () => void) => () => void;
}

const defaultGpu: BadgeGpu = {
  device: gpuDevice,
  refused: gpuRefused,
  watch: watchGpu,
};

interface TaskbarBadgeProps {
  readonly gpu?: BadgeGpu;
}

export function TaskbarBadge({ gpu = defaultGpu }: TaskbarBadgeProps = {}) {
  const known = useShell((state) => state.tabs !== undefined);
  const soleTool = useShell(soleToolOf);
  const { badgeTaskbar } = useShellActions();
  const source = useRef<HTMLSpanElement>(null);
  const platform =
    typeof document === 'undefined'
      ? undefined
      : document.documentElement.dataset.platform;
  const supported = platform === undefined || platform === 'win32';
  useEffect(() => {
    if (!supported) {
      return undefined;
    }
    const icon = source.current?.querySelector('svg');
    const ground = source.current?.parentElement;
    if (soleTool === undefined || !icon || !ground) {
      if (known) {
        badgeTaskbar();
      }
      return undefined;
    }
    let drawn = 0;
    const draw = () => {
      const drawing = ++drawn;
      void badgeImageOf(icon, cssOf(groundUnder(ground)))
        .catch(() => undefined)
        .then((png) => {
          if (drawing === drawn) {
            badgeTaskbar(soleTool, png);
          }
        });
    };
    const scheduled = afterPaint(draw);
    const gpuSettled = () => gpu.device() !== undefined || gpu.refused();
    let startupSettled = gpuSettled();
    const askWhenReady = () => {
      if (startupSettled) {
        scheduled.ask();
      }
    };
    let unwatchGpu: (() => void) | undefined;
    if (startupSettled) {
      scheduled.ask();
    } else {
      unwatchGpu = gpu.watch(() => {
        if (gpuSettled()) {
          startupSettled = true;
          unwatchGpu?.();
          unwatchGpu = undefined;
          scheduled.ask();
        }
      });
    }
    const unwatchScheme = watchScheme(askWhenReady);
    return () => {
      drawn += 1;
      unwatchGpu?.();
      scheduled.cancel();
      unwatchScheme();
    };
  }, [supported, known, soleTool, badgeTaskbar, gpu]);
  return !supported || soleTool === undefined ? null : (
    <span ref={source} hidden>
      <ToolIcon tool={soleTool} pixelRatio={1} />
    </span>
  );
}
