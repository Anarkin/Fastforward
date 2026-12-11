import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import type { HostToOverlay, OverlayToHost } from '../shared/protocol';

export interface OverlayBridge {
  readonly platform: string;
  readonly post: (message: OverlayToHost) => void;
  readonly listen: (handler: (message: HostToOverlay) => void) => () => void;
}

const fallbackBridge: OverlayBridge = {
  platform: 'win32',
  post: () => undefined,
  listen: () => () => undefined,
};

export function readOverlayBridge(host: unknown = window): OverlayBridge {
  const candidate = ownPropertyOf(host, 'captureBridge');
  if (!isRecord(candidate)) {
    return fallbackBridge;
  }
  const platform = ownPropertyOf(candidate, 'platform');
  const post = ownPropertyOf(candidate, 'post');
  const listen = ownPropertyOf(candidate, 'listen');
  if (typeof post !== 'function' || typeof listen !== 'function') {
    return fallbackBridge;
  }
  return {
    platform: typeof platform === 'string' ? platform : fallbackBridge.platform,
    post: (message) => {
      Reflect.apply(post, candidate, [message]);
    },
    listen: (handler) => {
      const stop: unknown = Reflect.apply(listen, candidate, [handler]);
      return typeof stop === 'function'
        ? () => {
            Reflect.apply(stop, undefined, []);
          }
        : () => undefined;
    },
  };
}
