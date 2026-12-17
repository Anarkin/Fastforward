import { maxImageSize } from '../../../lib/shared/images';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  count,
  flag,
  optional,
  tagged,
  text,
  typed,
  type Decoded,
  type Schema,
} from '../../../lib/shared/schema';
import { canvasSizeLimit, paintCanvasSchema, type PaintCanvas } from './canvas';
import { paintObjectsSchema, type PaintObject } from './objects';
import { paintPrefsSchema, type PaintPrefs } from './prefs';

export const viewVersion = 1;

const bytesSchema: Schema<Uint8Array> = {
  decode: (value) => {
    if (
      value instanceof Uint8Array &&
      value.byteLength > 0 &&
      value.byteLength <= maxImageSize
    ) {
      return value.byteOffset === 0 &&
        value.byteLength === value.buffer.byteLength
        ? value
        : new Uint8Array(value);
    }
    if (
      value instanceof ArrayBuffer &&
      value.byteLength > 0 &&
      value.byteLength <= maxImageSize
    ) {
      return new Uint8Array(value);
    }
    return undefined;
  },
  encode: () => undefined,
};

const revisionSchema = count({ min: 0, integer: true });
const blankSideSchema = count({ min: 1, max: canvasSizeLimit, integer: true });

export const paintToHostDecoder = tagged(
  'type',
  typed('refresh', { tab: text() }),
  typed('sizeBlank', {
    tab: text(),
    width: blankSideSchema,
    height: blankSideSchema,
  }),
  typed('syncObjects', {
    tab: text(),
    objects: paintObjectsSchema,
    canvas: optional(paintCanvasSchema),
    revision: revisionSchema,
  }),
  typed('save', {
    tab: text(),
    bytes: optional(bytesSchema),
    revision: optional(revisionSchema),
    overwrite: optional(flag()),
  }),
  typed('readAgain', { tab: text() }),
  typed('limitReached', { tab: text() }),
  typed('saveToFolder', {
    tab: text(),
    bytes: optional(bytesSchema),
    revision: optional(revisionSchema),
  }),
  typed('copyImage', { tab: text(), png: optional(bytesSchema) }),
  typed('objectCopied', { tab: text() }),
  typed('paste', {
    tab: text(),
    hasObject: flag(),
    assetId: optional(text({ max: 64 })),
    x: optional(count({ min: 0, max: 100_000 })),
    y: optional(count({ min: 0, max: 100_000 })),
  }),
  typed('rendered', {
    tab: text(),
    requestId: text({ max: 64 }),
    bytes: optional(bytesSchema),
  }),
  typed('setRealSize', { realSize: flag() }),
  typed('setPrefs', { prefs: paintPrefsSchema }),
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
  readonly objects?: readonly PaintObject[];
  readonly canvas?: PaintCanvas;
  readonly revision?: number;
  readonly savedRevision?: number;
}

export type PaintToWebview =
  | { readonly type: 'settings'; readonly realSize: boolean }
  | { readonly type: 'prefs'; readonly prefs: PaintPrefs }
  | {
      readonly type: 'show';
      readonly tab: string;
      readonly file: string;
      readonly unsaved?: true;
      readonly unsized?: true;
    }
  | ({ readonly type: 'painting' } & PaintedView)
  | {
      readonly type: 'saved';
      readonly tab: string;
      readonly savedRevision: number;
      readonly size: number;
    }
  | {
      readonly type: 'requestRender';
      readonly tab: string;
      readonly requestId: string;
      readonly mimeType: string;
      readonly version: string;
      readonly objects: readonly PaintObject[];
      readonly canvas?: PaintCanvas;
    }
  | {
      readonly type: 'pastedImage';
      readonly tab: string;
      readonly assetId: string;
      readonly width: number;
      readonly height: number;
      readonly x?: number;
      readonly y?: number;
    }
  | { readonly type: 'pasteObject'; readonly tab: string }
  | { readonly type: 'askChangedOnDisk'; readonly tab: string }
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string };
