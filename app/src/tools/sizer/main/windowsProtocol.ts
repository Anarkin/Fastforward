import type { Box, Size } from '../../../lib/shared/geometry';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import type { ResizeResult, WindowTarget } from './tool';

export const sizerWorkerSharedBytes = 16;
export const sizerWorkerCloseAt = 0;
export const sizerWorkerThreadIdAt = 1;
export const sizerWorkerWakeCode = 0x800b;
export const sizerWorkerCloseCode = 0x800c;

export type WindowsSizerAsk =
  | { readonly type: 'active'; readonly id: number }
  | { readonly type: 'focus'; readonly id: number; readonly handleId: string }
  | {
      readonly type: 'resize';
      readonly id: number;
      readonly handleId: string;
      readonly physical: Size;
    }
  | { readonly type: 'watch'; readonly enabled: boolean }
  | { readonly type: 'exclude'; readonly handles: readonly string[] };

export type WindowsSizerAnswer =
  | { readonly type: 'ready' }
  | {
      readonly type: 'active';
      readonly id: number;
      readonly target: WindowTarget | undefined;
    }
  | {
      readonly type: 'focus';
      readonly id: number;
      readonly focused: boolean;
    }
  | {
      readonly type: 'resize';
      readonly id: number;
      readonly result: ResizeResult;
    }
  | {
      readonly type: 'resizing';
      readonly physical: Size;
      readonly logical: Size;
      readonly scaleFactor: number;
      readonly boundsPhysical: Box;
      readonly workAreaPhysical: Box;
    }
  | { readonly type: 'resizeEnd' };

function sizeOf(value: unknown): Size | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const width = ownPropertyOf(value, 'width');
  const height = ownPropertyOf(value, 'height');
  return typeof width === 'number' && typeof height === 'number'
    ? { width, height }
    : undefined;
}

function boxOf(value: unknown): Box | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const left = ownPropertyOf(value, 'left');
  const top = ownPropertyOf(value, 'top');
  const width = ownPropertyOf(value, 'width');
  const height = ownPropertyOf(value, 'height');
  return typeof left === 'number' &&
    typeof top === 'number' &&
    typeof width === 'number' &&
    typeof height === 'number'
    ? { left, top, width, height }
    : undefined;
}

function targetOf(value: unknown): WindowTarget | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const id = ownPropertyOf(value, 'id');
  const title = ownPropertyOf(value, 'title');
  const physical = sizeOf(ownPropertyOf(value, 'physical'));
  const logical = sizeOf(ownPropertyOf(value, 'logical'));
  const scaleFactor = ownPropertyOf(value, 'scaleFactor');
  const workAreaPhysical = boxOf(ownPropertyOf(value, 'workAreaPhysical'));
  const workAreaLogical = boxOf(ownPropertyOf(value, 'workAreaLogical'));
  const fullScreen = ownPropertyOf(value, 'fullScreen');
  if (
    typeof id !== 'string' ||
    typeof title !== 'string' ||
    physical === undefined ||
    logical === undefined ||
    typeof scaleFactor !== 'number' ||
    workAreaPhysical === undefined ||
    workAreaLogical === undefined
  ) {
    return undefined;
  }
  return {
    id,
    title,
    physical,
    logical,
    scaleFactor,
    workAreaPhysical,
    workAreaLogical,
    ...(fullScreen === true && { fullScreen: true }),
  };
}

export function windowsSizerAskOf(value: unknown): WindowsSizerAsk | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const type = ownPropertyOf(value, 'type');
  if (type === 'active') {
    const id = ownPropertyOf(value, 'id');
    return typeof id === 'number' ? { type: 'active', id } : undefined;
  }
  if (type === 'focus') {
    const id = ownPropertyOf(value, 'id');
    const handleId = ownPropertyOf(value, 'handleId');
    return typeof id === 'number' && typeof handleId === 'string'
      ? { type: 'focus', id, handleId }
      : undefined;
  }
  if (type === 'resize') {
    const id = ownPropertyOf(value, 'id');
    const handleId = ownPropertyOf(value, 'handleId');
    const physical = sizeOf(ownPropertyOf(value, 'physical'));
    return typeof id === 'number' &&
      typeof handleId === 'string' &&
      physical !== undefined
      ? { type: 'resize', id, handleId, physical }
      : undefined;
  }
  if (type === 'watch') {
    const enabled = ownPropertyOf(value, 'enabled');
    return typeof enabled === 'boolean'
      ? { type: 'watch', enabled }
      : undefined;
  }
  if (type === 'exclude') {
    const handles = ownPropertyOf(value, 'handles');
    return Array.isArray(handles) &&
      handles.every((item) => typeof item === 'string')
      ? { type: 'exclude', handles }
      : undefined;
  }
  return undefined;
}

function resizeResultOf(value: unknown): ResizeResult | undefined {
  switch (value) {
    case 'ok':
    case 'elevated':
    case 'fullScreen':
    case 'gone':
    case 'failed':
      return value;
    default:
      return undefined;
  }
}

export function windowsSizerAnswerOf(
  value: unknown,
): WindowsSizerAnswer | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const type = ownPropertyOf(value, 'type');
  if (type === 'ready') {
    return { type: 'ready' };
  }
  if (type === 'resizeEnd') {
    return { type: 'resizeEnd' };
  }
  if (type === 'active') {
    const id = ownPropertyOf(value, 'id');
    const rawTarget = ownPropertyOf(value, 'target');
    if (typeof id !== 'number') {
      return undefined;
    }
    return {
      type: 'active',
      id,
      target: rawTarget === undefined ? undefined : targetOf(rawTarget),
    };
  }
  if (type === 'focus') {
    const id = ownPropertyOf(value, 'id');
    const focused = ownPropertyOf(value, 'focused');
    return typeof id === 'number' && typeof focused === 'boolean'
      ? { type: 'focus', id, focused }
      : undefined;
  }
  if (type === 'resize') {
    const id = ownPropertyOf(value, 'id');
    const result = resizeResultOf(ownPropertyOf(value, 'result'));
    return typeof id === 'number' && result !== undefined
      ? { type: 'resize', id, result }
      : undefined;
  }
  if (type === 'resizing') {
    const physical = sizeOf(ownPropertyOf(value, 'physical'));
    const logical = sizeOf(ownPropertyOf(value, 'logical'));
    const scaleFactor = ownPropertyOf(value, 'scaleFactor');
    const boundsPhysical = boxOf(ownPropertyOf(value, 'boundsPhysical'));
    const workAreaPhysical = boxOf(ownPropertyOf(value, 'workAreaPhysical'));
    return physical !== undefined &&
      logical !== undefined &&
      typeof scaleFactor === 'number' &&
      boundsPhysical !== undefined &&
      workAreaPhysical !== undefined
      ? {
          type: 'resizing',
          physical,
          logical,
          scaleFactor,
          boundsPhysical,
          workAreaPhysical,
        }
      : undefined;
  }
  return undefined;
}
