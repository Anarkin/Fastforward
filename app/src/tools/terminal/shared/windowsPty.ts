import type { WindowsPty } from './protocol';

export function windowsPtyOptions(windowsPty: WindowsPty | undefined) {
  return windowsPty && { windowsPty, reflowCursorLine: true };
}
