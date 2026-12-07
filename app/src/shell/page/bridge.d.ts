import type { Bridge } from '../shared/bridge';

declare global {
  interface Window {
    readonly bridge: Bridge<File>;
  }
}
