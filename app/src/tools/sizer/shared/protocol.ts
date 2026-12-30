import type { Size } from '../../../lib/shared/geometry';
import {
  count,
  oneOf,
  tagged,
  typed,
  type Decoded,
} from '../../../lib/shared/schema';
import { sizerUnits, type SizerUnit } from './settings';

export interface SizerPopupPreset {
  readonly index: number;
  readonly label: string;
  readonly width: number;
  readonly height: number;
  readonly counterpartWidth: number;
  readonly counterpartHeight: number;
  readonly fitsWorkArea: boolean;
}

export interface SizerPopupInit {
  readonly targetTitle: string;
  readonly physical: Size;
  readonly logical: Size;
  readonly scaleFactor: number;
  readonly unit: SizerUnit;
  readonly presets: readonly SizerPopupPreset[];
}

export interface SizerPillUpdate {
  readonly physical: Size;
  readonly logical: Size;
  readonly scaleFactor: number;
}

export type HostToSizer =
  | { readonly type: 'popup'; readonly data: SizerPopupInit }
  | { readonly type: 'pill'; readonly data: SizerPillUpdate }
  | { readonly type: 'hide' };

export const sizerToHostDecoder = tagged(
  'type',
  typed('ready', {}),
  typed('choose', { index: count({ min: 0, integer: true }) }),
  typed('setUnit', { unit: oneOf(sizerUnits) }),
  typed('cancel', {}),
  typed('measured', {
    width: count({ min: 1, max: 4096 }),
    height: count({ min: 1, max: 4096 }),
  }),
);

export type SizerToHost = Decoded<typeof sizerToHostDecoder>;
