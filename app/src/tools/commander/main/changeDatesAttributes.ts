import * as path from 'node:path';
import { fs } from '../../../lib/main/files';
import { strings } from '../../../lib/shared/strings';
import {
  isActionableDatePlanItem,
  planDateChanges,
  writeFallbackOffsetOf,
  type ChangeFileInfo,
  type ChangeProgress,
  type DateAction,
  type DatePlanItem,
  type DateTargets,
} from '../shared/changeFiles';
import { timestampOfDateParts } from '../shared/dateParts';
import type { FlagChanges } from '../shared/mediaTypes';
import { relativeBaseOf } from '../shared/renamePaths';
import { isAbortError } from './changeInspection';
import { writeFileFlags } from './fileFlags';
import { setFileTimes } from './fileTimes';
import type { MediaMetadataAccess } from './mediaMetadata';

export interface ChangeDatesResult {
  readonly succeeded: number;
  readonly failed: number;
  readonly stopped: boolean;
  readonly mediaWritten: boolean;
  readonly touched: readonly string[];
}

export function actionableDatePlan(
  items: readonly ChangeFileInfo[],
  targets: DateTargets,
  action: DateAction,
  offsetMinutes: number,
  mediaLoading = false,
): readonly DatePlanItem[] {
  const plan = planDateChanges(
    items,
    targets,
    action,
    offsetMinutes,
    mediaLoading,
  );
  return plan.some((item) => item.status === 'loadingMedia')
    ? []
    : plan.filter(isActionableDatePlanItem);
}

export async function runChangeDates(options: {
  readonly folder: string;
  readonly actionable: readonly DatePlanItem[];
  readonly action: DateAction;
  readonly offsetMinutes: number;
  readonly platform: NodeJS.Platform;
  readonly mediaMetadata: MediaMetadataAccess | undefined;
  readonly signal: AbortSignal;
  readonly onProgress: (progress: ChangeProgress) => void;
}): Promise<ChangeDatesResult> {
  const { actionable } = options;

  let succeeded = 0;
  let failed = 0;
  let stopped = false;
  let mediaWritten = false;
  const touched: string[] = [];

  for (let i = 0; i < actionable.length; i++) {
    if (options.signal.aborted) {
      stopped = true;
      break;
    }
    const item = actionable[i];
    const full = path.join(options.folder, item.relative);
    options.onProgress({
      kind: 'dates',
      done: i,
      total: actionable.length,
      current: relativeBaseOf(item.relative, options.platform),
    });
    let wrote = false;
    try {
      const targetDate = item.newDate;
      if (targetDate !== undefined) {
        if (item.writeMedia && options.mediaMetadata !== undefined) {
          const stat = await fs.promises.lstat(full);
          if (stat.isSymbolicLink()) {
            throw new Error('Cannot write media date to a symbolic link.');
          }
          const offset = writeFallbackOffsetOf(
            options.action,
            options.offsetMinutes,
            targetDate,
          );
          await options.mediaMetadata.writeDate(
            full,
            targetDate,
            offset,
            options.signal,
          );
          wrote = true;
          mediaWritten = true;
        }
        if (item.writeModified || item.writeCreated) {
          const ms = timestampOfDateParts(targetDate);
          await setFileTimes(full, {
            ...(item.writeModified && { modified: ms }),
            ...(item.writeCreated && { created: ms }),
          });
          wrote = true;
        }
      }
      succeeded++;
    } catch (error) {
      if (isAbortError(error) || options.signal.aborted) {
        stopped = true;
        break;
      }
      failed++;
    } finally {
      if (wrote) {
        touched.push(item.relative);
      }
    }
  }

  return { succeeded, failed, stopped, mediaWritten, touched };
}

export interface ChangeAttributesResult {
  readonly succeeded: number;
  readonly failed: number;
  readonly touched: readonly string[];
}

export async function runChangeAttributes(options: {
  readonly folder: string;
  readonly items: readonly ChangeFileInfo[];
  readonly changes: FlagChanges;
  readonly platform: NodeJS.Platform;
  readonly signal: AbortSignal;
  readonly onProgress: (progress: ChangeProgress) => void;
}): Promise<ChangeAttributesResult> {
  let succeeded = 0;
  let failed = 0;
  const touched: string[] = [];

  for (let i = 0; i < options.items.length; i++) {
    if (options.signal.aborted) {
      break;
    }
    const item = options.items[i];
    const full = path.join(options.folder, item.relative);
    options.onProgress({
      kind: 'attributes',
      done: i,
      total: options.items.length,
      current: item.name,
    });
    try {
      await writeFileFlags(full, options.changes, options.platform);
      succeeded++;
      touched.push(item.relative);
    } catch {
      failed++;
    }
  }

  return { succeeded, failed, touched };
}

export function changeDatesNotice(
  result: ChangeDatesResult,
): { readonly level: 'info' | 'error'; readonly message: string } | undefined {
  if (result.stopped) {
    return {
      level: 'info',
      message: strings.commander.changeDatesStopped(result.succeeded),
    };
  }
  if (result.failed > 0) {
    return {
      level: 'error',
      message: strings.commander.changeDatesPartial(
        result.succeeded,
        result.failed,
      ),
    };
  }
  if (result.succeeded > 0) {
    return {
      level: 'info',
      message: strings.commander.changeDatesCount(result.succeeded),
    };
  }
  return undefined;
}

export function changeAttributesNotice(
  result: ChangeAttributesResult,
): { readonly level: 'info' | 'error'; readonly message: string } | undefined {
  if (result.failed > 0) {
    return {
      level: 'error',
      message: strings.commander.changeAttributesPartial(
        result.succeeded,
        result.failed,
      ),
    };
  }
  if (result.succeeded > 0) {
    return {
      level: 'info',
      message: strings.commander.changeAttributesCount(result.succeeded),
    };
  }
  return undefined;
}
