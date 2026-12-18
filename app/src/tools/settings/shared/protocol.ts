import {
  json,
  tagged,
  text,
  typed,
  type Decoded,
} from '../../../lib/shared/schema';
import type { Sentence } from '../../../lib/shared/sentences';
import type { Shape } from '../../../lib/shared/shapes';

export const viewVersion = 1;

export interface Setting {
  readonly path: string;
  readonly shape: Shape;
  readonly value: unknown;
  readonly usual: unknown;
  readonly problems?: readonly Sentence[];
  readonly warnings?: readonly Sentence[];
}

export interface ListedSettings {
  readonly settings: readonly Setting[];
  readonly problems: readonly Sentence[];
  readonly changeable: boolean;
}

export const settingsToHostDecoder = tagged(
  'type',
  typed('change', { path: text({ max: 256 }), value: json() }),
  typed('reset', { path: text({ max: 256 }) }),
  typed('typing', {}),
);

export type SettingsToHost = Decoded<typeof settingsToHostDecoder>;

export type SettingsToWebview =
  | { readonly type: 'show'; readonly tab: string }
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string }
  | ({ readonly type: 'listed'; readonly applied?: string } & ListedSettings)
  | {
      readonly type: 'refused';
      readonly path: string;
      readonly problems: readonly Sentence[];
    }
  | { readonly type: 'reveal'; readonly path: string };
