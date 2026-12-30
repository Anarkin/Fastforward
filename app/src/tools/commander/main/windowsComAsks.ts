import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import type { BinSummary, BinVolume } from '../shared/bin';
import type { BinEmptyResult } from './binAccess';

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
    }
  | {
      readonly id: number;
      readonly kind: 'queryRecycleBin';
    }
  | {
      readonly id: number;
      readonly kind: 'emptyRecycleBin';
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
      readonly kind: 'queryRecycleBin';
      readonly summary: BinSummary;
    }
  | {
      readonly id: number;
      readonly kind: 'emptyRecycleBin';
      readonly result: BinEmptyResult;
    }
  | {
      readonly id: number;
      readonly kind: 'failed';
      readonly message: string;
    };

function nonNegativeCount(value: unknown): number | undefined {
  return typeof value === 'number' && Number.isFinite(value) && value >= 0
    ? value
    : undefined;
}

function binVolumeOf(raw: unknown): BinVolume | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const location = ownPropertyOf(raw, 'location');
  const items = nonNegativeCount(ownPropertyOf(raw, 'items'));
  const rawBytes = ownPropertyOf(raw, 'bytes');
  const bytes = rawBytes === undefined ? undefined : nonNegativeCount(rawBytes);
  if (
    typeof location !== 'string' ||
    items === undefined ||
    (rawBytes !== undefined && bytes === undefined)
  ) {
    return undefined;
  }
  return { location, items, bytes };
}

function binSummaryOf(raw: unknown): BinSummary | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const items = nonNegativeCount(ownPropertyOf(raw, 'items'));
  const rawBytes = ownPropertyOf(raw, 'bytes');
  const bytes = rawBytes === undefined ? undefined : nonNegativeCount(rawBytes);
  const rawVolumes = ownPropertyOf(raw, 'volumes');
  if (
    items === undefined ||
    (rawBytes !== undefined && bytes === undefined) ||
    !Array.isArray(rawVolumes)
  ) {
    return undefined;
  }
  const volumes: BinVolume[] = [];
  for (const item of rawVolumes) {
    const parsed = binVolumeOf(item);
    if (parsed === undefined) {
      return undefined;
    }
    volumes.push(parsed);
  }
  return { items, bytes, volumes };
}

function binEmptyResultOf(raw: unknown): BinEmptyResult | undefined {
  if (!isRecord(raw)) {
    return undefined;
  }
  const rawRemaining = ownPropertyOf(raw, 'remaining');
  const remaining =
    rawRemaining === undefined ? undefined : binSummaryOf(rawRemaining);
  const failedReason = ownPropertyOf(raw, 'failedReason');
  if (
    (rawRemaining !== undefined && remaining === undefined) ||
    (failedReason !== undefined && typeof failedReason !== 'string')
  ) {
    return undefined;
  }
  return failedReason === undefined
    ? { remaining }
    : { remaining, failedReason };
}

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
  if (kind === 'queryRecycleBin') {
    return { id, kind: 'queryRecycleBin' };
  }
  if (kind === 'emptyRecycleBin') {
    return { id, kind: 'emptyRecycleBin' };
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
  if (kind === 'queryRecycleBin') {
    const summary = binSummaryOf(ownPropertyOf(raw, 'summary'));
    return summary === undefined
      ? undefined
      : { id, kind: 'queryRecycleBin', summary };
  }
  if (kind === 'emptyRecycleBin') {
    const result = binEmptyResultOf(ownPropertyOf(raw, 'result'));
    return result === undefined
      ? undefined
      : { id, kind: 'emptyRecycleBin', result };
  }
  if (kind === 'failed') {
    const message = ownPropertyOf(raw, 'message');
    return typeof message === 'string'
      ? { id, kind: 'failed', message }
      : undefined;
  }
  return undefined;
}
