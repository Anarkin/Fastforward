import type { Box } from '../../../lib/shared/geometry';
import {
  count,
  oneOf,
  record,
  tagged,
  text,
  typed,
  type Decoded,
  type Schema,
} from '../../../lib/shared/schema';

const videoExtensions = ['mp4', 'webm'] as const;
const imageTargets = ['clipboard', 'paint'] as const;

export type VideoExtension = (typeof videoExtensions)[number];
export type ImageCaptureTarget = (typeof imageTargets)[number];

const boxSchema = record(
  {
    left: count({ min: 0 }),
    top: count({ min: 0 }),
    width: count({ min: 1 }),
    height: count({ min: 1 }),
  },
  { strict: true },
);

const sizeSchema = record(
  {
    width: count({ min: 1 }),
    height: count({ min: 1 }),
  },
  { strict: true },
);

export const maxVideoChunkBytes = 64 * 1024 * 1024;

const bytesSchema: Schema<Uint8Array> = {
  decode: (value) => {
    if (value instanceof Uint8Array && value.byteLength <= maxVideoChunkBytes) {
      return value.byteOffset === 0 &&
        value.byteLength === value.buffer.byteLength
        ? value
        : new Uint8Array(value);
    }
    if (
      value instanceof ArrayBuffer &&
      value.byteLength <= maxVideoChunkBytes
    ) {
      return new Uint8Array(value);
    }
    return undefined;
  },
  encode: () => undefined,
};

export const overlayToHostDecoder = tagged(
  'type',
  typed('ready', {}),
  typed('chooseImage', {
    target: oneOf(imageTargets),
    rect: boxSchema,
    viewport: sizeSchema,
  }),
  typed('startVideo', { rect: boxSchema }),
  typed('videoChunk', { bytes: bytesSchema }),
  typed('videoDone', { extension: oneOf(videoExtensions) }),
  typed('videoFailed', { reason: text({ max: 1024 }) }),
  typed('cancel', {}),
);

export type OverlayToHost = Decoded<typeof overlayToHostDecoder>;

export interface OverlayInit {
  readonly width: number;
  readonly height: number;
  readonly scaleFactor: number;
  readonly physicalWidth: number;
  readonly physicalHeight: number;
  readonly clientScreen?: Box;
  readonly monitorScreen?: Box;
}

export type HostToOverlay =
  | ({ readonly type: 'init' } & OverlayInit)
  | { readonly type: 'reset' }
  | { readonly type: 'shutter' }
  | { readonly type: 'stopVideo' };
