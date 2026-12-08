import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';

export type WindowsComRequest =
  | {
      readonly id: number;
      readonly kind: 'knownFolder';
      readonly name: string;
    }
  | {
      readonly id: number;
      readonly kind: 'googleDriveStream';
      readonly file: string;
    };

export type WindowsComAsk = WindowsComRequest | { readonly kind: 'close' };

export type WindowsComAnswer =
  | {
      readonly id: number;
      readonly kind: 'knownFolder';
      readonly folder: string | undefined;
    }
  | {
      readonly id: number;
      readonly kind: 'googleDriveStream';
      readonly streamed: boolean;
    }
  | {
      readonly id: number;
      readonly kind: 'failed';
      readonly message: string;
    };

export function windowsComAskOf(raw: unknown): WindowsComAsk | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const kind = ownPropertyOf(raw, 'kind');
  if (kind === 'close') {
    return { kind: 'close' };
  }
  const id = ownPropertyOf(raw, 'id');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return undefined;
  }
  if (kind === 'knownFolder') {
    const name = ownPropertyOf(raw, 'name');
    return typeof name === 'string'
      ? { id, kind: 'knownFolder', name }
      : undefined;
  }
  if (kind === 'googleDriveStream') {
    const file = ownPropertyOf(raw, 'file');
    return typeof file === 'string'
      ? { id, kind: 'googleDriveStream', file }
      : undefined;
  }
  return undefined;
}

export function windowsComAnswerOf(raw: unknown): WindowsComAnswer | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const id = ownPropertyOf(raw, 'id');
  const kind = ownPropertyOf(raw, 'kind');
  if (typeof id !== 'number' || !Number.isSafeInteger(id) || id <= 0) {
    return undefined;
  }
  if (kind === 'knownFolder') {
    const folder = ownPropertyOf(raw, 'folder');
    return folder === undefined || typeof folder === 'string'
      ? { id, kind: 'knownFolder', folder }
      : undefined;
  }
  if (kind === 'googleDriveStream') {
    const streamed = ownPropertyOf(raw, 'streamed');
    return typeof streamed === 'boolean'
      ? { id, kind: 'googleDriveStream', streamed }
      : undefined;
  }
  if (kind === 'failed') {
    const message = ownPropertyOf(raw, 'message');
    return typeof message === 'string'
      ? { id, kind: 'failed', message }
      : undefined;
  }
  return undefined;
}
