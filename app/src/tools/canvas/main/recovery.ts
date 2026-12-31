import { randomUUID } from 'node:crypto';
import { bytesVersion } from '../../../lib/main/fileVersions';
import { isObject } from '../../../lib/main/json';
import { reasonOf } from '../../../lib/main/reasons';
import type { RecoveryCopies } from '../../../lib/main/recoveryCopies';
import { hasCode } from '../../../lib/shared/errors';
import { ownPropertyOf } from '../../../lib/shared/objects';
import type { Sentence } from '../../../lib/shared/sentences';
import { strings } from '../../../lib/shared/strings';
import { maxBoardBytes } from '../shared/board';
import type { ReadWithin } from './access';
import { EditedBoard, type Checkpoint } from './edited';
import { boardOf } from './reading';

export const recoveryKey = (tab: string) => `canvas ${tab}`;

const newBoard = '{}';

export interface HeldBoard {
  readonly file: string;
  readonly board: EditedBoard;
  made: boolean;
  stamp: string | undefined;
  outside: boolean;
  recovered?: boolean | undefined;
  untoldOutside?: boolean | undefined;
  savingOver?: { readonly stamp: string | undefined } | undefined;
  toldChange?: string | undefined;
  gone?: boolean;
  untoldGone?: boolean;
}

export type BoardFileRead =
  | { readonly held: HeldBoard; readonly skipped: number }
  | { readonly error: Sentence };

interface BoardFileAccess {
  readonly sizeOf: (file: string) => Promise<number>;
  readonly readFile: (file: string) => Promise<Buffer>;
  readonly readWithin?: ReadWithin;
  readonly stampOf?: (file: string) => Promise<string | undefined>;
}

interface RecoveredBoard {
  readonly text: string;
  readonly hasStamp: boolean;
  readonly stamp: string | undefined;
}

function recoveredBoard(
  copy: unknown,
  file: string,
): RecoveredBoard | undefined {
  if (!isObject(copy) || copy.file !== file || typeof copy.text !== 'string') {
    return undefined;
  }
  const stamp = ownPropertyOf(copy, 'stamp');
  if (stamp === null) {
    return { text: copy.text, hasStamp: true, stamp: undefined };
  }
  if (typeof stamp === 'string') {
    return { text: copy.text, hasStamp: true, stamp };
  }
  return { text: copy.text, hasStamp: false, stamp: undefined };
}

function outsideChangeKey(stamp: string | undefined): string {
  if (stamp === undefined) {
    return 'missing';
  }
  return stamp.startsWith('unreadable:') ? 'unreadable' : stamp;
}

export function hasRecoveredBoard(
  recovery: RecoveryCopies | undefined,
  tab: string,
  file: string,
): boolean {
  return recoveredBoard(recovery?.peek(recoveryKey(tab)), file) !== undefined;
}

export function applyRecoveredBoard(
  recovery: RecoveryCopies | undefined,
  tab: string,
  file: string,
  held: HeldBoard,
): boolean {
  const recovered = recoveredBoard(recovery?.take(recoveryKey(tab)), file);
  if (recovered === undefined) {
    return false;
  }
  const diskStamp = held.stamp;
  const outside = recovered.hasStamp && recovered.stamp !== diskStamp;
  if (!held.board.recover(recovered.text, !held.made && !outside)) {
    return false;
  }
  held.recovered = true;
  if (recovered.hasStamp) {
    held.stamp = recovered.stamp;
    held.outside = outside;
    if (held.outside) {
      held.untoldOutside = true;
      held.toldChange = outsideChangeKey(diskStamp);
    }
  }
  return true;
}

export function keepBoardCopy(
  recovery: RecoveryCopies | undefined,
  tab: string,
  held: HeldBoard,
): void {
  if (held.board.changed() || held.gone === true) {
    const text = held.board.text();
    if (Buffer.byteLength(text, 'utf8') > maxBoardBytes) {
      recovery?.drop(recoveryKey(tab));
      return;
    }
    recovery?.keep(recoveryKey(tab), () => ({
      file: held.file,
      text,
      stamp: held.stamp ?? null,
    }));
  } else {
    recovery?.drop(recoveryKey(tab));
  }
}

const utf8 = new TextDecoder('utf-8', { fatal: true, ignoreBOM: true });

function utf8TextOf(bytes: Uint8Array): string | undefined {
  try {
    return utf8.decode(bytes);
  } catch {
    return undefined;
  }
}

export async function readBoardFile(
  access: BoardFileAccess,
  file: string,
  maxBytes: number,
): Promise<BoardFileRead> {
  try {
    let bytes: Buffer;
    if (access.readWithin !== undefined) {
      const read = await access
        .readWithin(file, maxBytes)
        .catch((error: unknown) => {
          if (hasCode(error, 'ENOENT')) {
            return undefined;
          }
          throw error;
        });
      if (read === undefined) {
        return {
          held: {
            file,
            board: new EditedBoard(newBoard),
            made: true,
            stamp: undefined,
            outside: false,
          },
          skipped: 0,
        };
      }
      if (read.tooLarge !== undefined) {
        return { error: strings.canvas.tooLarge(file) };
      }
      bytes = read.bytes;
    } else {
      const size = await access.sizeOf(file).catch((error: unknown) => {
        if (hasCode(error, 'ENOENT')) {
          return undefined;
        }
        throw error;
      });
      if (size === undefined) {
        return {
          held: {
            file,
            board: new EditedBoard(newBoard),
            made: true,
            stamp: undefined,
            outside: false,
          },
          skipped: 0,
        };
      }
      if (size > maxBytes) {
        return { error: strings.canvas.tooLarge(file) };
      }
      bytes = await access.readFile(file);
    }
    if (bytes.byteLength > maxBytes) {
      return { error: strings.canvas.tooLarge(file) };
    }
    const text = utf8TextOf(bytes);
    if (text === undefined) {
      return { error: strings.canvas.notUtf8(file) };
    }
    const read = boardOf(text);
    switch (read.kind) {
      case 'board': {
        const board = new EditedBoard(text);
        return {
          held: {
            file,
            board,
            made: false,
            stamp: bytesVersion(bytes),
            outside: false,
          },
          skipped: read.skipped,
        };
      }
      case 'notJson':
        return { error: strings.canvas.notJson(file) };
      case 'notBoard':
        return { error: strings.canvas.notBoard(file) };
      default:
        return read satisfies never;
    }
  } catch (error) {
    return { error: strings.textFile.couldNotRead(file, reasonOf(error)) };
  }
}

export async function boardStampOf(
  access: BoardFileAccess,
  file: string,
  maxBytes: number,
): Promise<string | undefined> {
  if (access.stampOf !== undefined) {
    return access.stampOf(file);
  }
  try {
    if (access.readWithin !== undefined) {
      const read = await access.readWithin(file, maxBytes);
      return read.tooLarge !== undefined
        ? `size:${read.tooLarge}`
        : bytesVersion(read.bytes);
    }
    const size = await access.sizeOf(file);
    if (size > maxBytes) {
      return `size:${size}`;
    }
    const bytes = await access.readFile(file);
    if (bytes.byteLength > maxBytes) {
      return `size:${bytes.byteLength}`;
    }
    return bytesVersion(bytes);
  } catch (error) {
    return hasCode(error, 'ENOENT') ? undefined : `unreadable:${randomUUID()}`;
  }
}

export function needsOverwriteApproval(
  held: HeldBoard,
  onDisk: string | undefined,
  overwriteChanged: boolean,
): boolean {
  if (overwriteChanged) {
    held.savingOver = { stamp: onDisk };
  }
  if (
    (held.savingOver === undefined || held.savingOver.stamp !== onDisk) &&
    (held.outside || onDisk !== held.stamp)
  ) {
    held.savingOver = undefined;
    held.outside = true;
    return true;
  }
  return false;
}

export function markBoardAsOnDisk(held: HeldBoard): void {
  held.outside = false;
  held.untoldOutside = false;
  held.toldChange = undefined;
}

export function markBoardSaved(
  held: HeldBoard,
  checkpoint: Checkpoint,
  bytes: Uint8Array,
): void {
  held.stamp = bytesVersion(bytes);
  held.savingOver = undefined;
  markBoardAsOnDisk(held);
  held.board.saved(checkpoint);
  held.made = false;
  held.gone = false;
  held.untoldGone = false;
}

export function markBoardGone(held: HeldBoard): boolean {
  if (held.made && !held.outside && held.stamp === undefined) {
    return false;
  }
  held.made = true;
  held.gone = true;
  held.stamp = undefined;
  held.savingOver = undefined;
  markBoardAsOnDisk(held);
  return true;
}

export function markBoardOutside(
  held: HeldBoard,
  stamp: string | undefined,
  hasShownPages: boolean,
): boolean {
  const changeKey = outsideChangeKey(stamp);
  held.outside = true;
  if (held.toldChange === changeKey || !hasShownPages) {
    return false;
  }
  held.toldChange = changeKey;
  held.untoldOutside = false;
  return true;
}

function saveFailureMessage(
  file: string,
  error: unknown,
  readOnly?: (error: unknown) => boolean,
): Sentence {
  return readOnly?.(error) === true
    ? strings.canvas.readOnly(file)
    : strings.canvas.couldNotSave(file, reasonOf(error));
}

export async function saveBoardCheckpoint(
  access: {
    readonly saveFile: (file: string, bytes: Uint8Array) => Promise<unknown>;
    readonly readOnly?: (error: unknown) => boolean;
  },
  held: HeldBoard,
  maxBytes: number,
): Promise<
  | {
      readonly ok: true;
      readonly checkpoint: Checkpoint;
      readonly bytes: Uint8Array;
    }
  | { readonly ok: false; readonly message: Sentence }
> {
  const checkpoint = held.board.checkpoint();
  const bytes = new TextEncoder().encode(checkpoint.text);
  if (bytes.byteLength > maxBytes) {
    return { ok: false, message: strings.canvas.tooLarge(held.file) };
  }
  try {
    await access.saveFile(held.file, bytes);
    return { ok: true, checkpoint, bytes };
  } catch (error) {
    return {
      ok: false,
      message: saveFailureMessage(held.file, error, access.readOnly),
    };
  }
}

export async function loadRecoveredBoard(
  access: BoardFileAccess & { readonly recovery?: RecoveryCopies },
  loadingRecovery: Map<string, object>,
  heldMap: Map<string, HeldBoard>,
  tab: string,
  file: string,
  maxBytes: number,
): Promise<
  | { readonly kind: 'held'; readonly held: HeldBoard; readonly added: boolean }
  | { readonly kind: 'clean' }
  | { readonly kind: 'cancelled' }
  | { readonly kind: 'error'; readonly message: Sentence }
> {
  const loading = {};
  loadingRecovery.set(tab, loading);
  let read: BoardFileRead;
  let cancelled = false;
  try {
    read = await readBoardFile(access, file, maxBytes);
  } finally {
    cancelled = loadingRecovery.get(tab) !== loading;
    if (!cancelled) {
      loadingRecovery.delete(tab);
    }
  }
  if (cancelled) {
    return { kind: 'cancelled' };
  }
  if ('error' in read) {
    return { kind: 'error', message: read.error };
  }
  const existing = heldMap.get(tab);
  if (existing !== undefined) {
    return { kind: 'held', held: existing, added: false };
  }
  if (!applyRecoveredBoard(access.recovery, tab, file, read.held)) {
    access.recovery?.drop(recoveryKey(tab));
    return { kind: 'clean' };
  }
  heldMap.set(tab, read.held);
  return { kind: 'held', held: read.held, added: true };
}
