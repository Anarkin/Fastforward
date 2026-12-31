import { randomBytes } from 'node:crypto';
import type { RecoveryCopies } from '../../../lib/main/recoveryCopies';
import type { SaveFolderAccess } from '../../../lib/main/saveFolder';
import type { Timer } from '../../../lib/main/timer';
import type { FileAccess } from './nodeFiles';

export type ReadWithin = (
  file: string,
  limit: number,
) => Promise<
  | { readonly bytes: Buffer; readonly tooLarge?: undefined }
  | { readonly bytes?: undefined; readonly tooLarge: number }
>;

export interface CanvasAccess extends SaveFolderAccess {
  readonly sizeOf: (file: string) => Promise<number>;
  readonly readFile: (file: string) => Promise<Buffer>;
  readonly readWithin?: ReadWithin;
  readonly saveFile: (file: string, bytes: Uint8Array) => Promise<unknown>;
  readonly stampOf?: (file: string) => Promise<string | undefined>;
  readonly showsGrid?: () => boolean;
  readonly saveShowGrid?: (shown: boolean) => Promise<void>;
  readonly readOnly?: (error: unknown) => boolean;
  readonly newId?: () => string;
  readonly watch?: (file: string, onChange: () => void) => () => void;
  readonly titleOf?: (url: string) => Promise<string | undefined>;
  readonly files?: FileAccess;
  readonly recovery?: RecoveryCopies;
  readonly timer?: Timer;
}

export const typedNodesWait = 500;

export const hexId = (): string => randomBytes(8).toString('hex');
