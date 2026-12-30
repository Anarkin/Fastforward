import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import type { HostToSizer, SizerToHost } from '../shared/protocol';

export interface SizerBridge {
  readonly platform: string;
  readonly post: (message: SizerToHost) => void;
  readonly listen: (handler: (message: HostToSizer) => void) => () => void;
}

const fallbackBridge: SizerBridge = {
  platform: 'win32',
  post: () => undefined,
  listen: () => () => undefined,
};

export function readBridge(host: unknown = window): SizerBridge {
  const candidate = ownPropertyOf(host, 'sizerBridge');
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
