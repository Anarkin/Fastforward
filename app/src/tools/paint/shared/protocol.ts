import { maxImageSize } from '../../../lib/shared/images';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  flag,
  tagged,
  text,
  typed,
  type Decoded,
  type Schema,
} from '../../../lib/shared/schema';

export const viewVersion = 1;

const bytesSchema: Schema<Uint8Array> = {
  decode: (value) => {
    if (value instanceof Uint8Array && value.byteLength <= maxImageSize) {
      return value;
    }
    if (value instanceof ArrayBuffer && value.byteLength <= maxImageSize) {
      return new Uint8Array(value);
    }
    return undefined;
  },
  encode: () => undefined,
};

export const paintToHostDecoder = tagged(
  'type',
  typed('refresh', { tab: text() }),
  typed('saveToFolder', { tab: text() }),
  typed('copyImage', { tab: text(), png: { optional: bytesSchema } }),
  typed('setRealSize', { realSize: flag() }),
);

export type PaintToHost = Decoded<typeof paintToHostDecoder>;

export interface PaintedView {
  readonly tab: string;
  readonly file: string;
  readonly unsaved?: true;
  readonly size?: number;
  readonly version?: string;
  readonly hidden?: readonly boolean[];
  readonly error?: Sentence;
}

export type PaintToWebview =
  | { readonly type: 'settings'; readonly realSize: boolean }
  | {
      readonly type: 'show';
      readonly tab: string;
      readonly file: string;
      readonly unsaved?: true;
    }
  | ({ readonly type: 'painting' } & PaintedView)
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string };
