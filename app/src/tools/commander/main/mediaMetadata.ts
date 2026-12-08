import type { DateParts } from '../shared/dateParts';
import type { MediaInfo } from '../shared/mediaTypes';

export interface MediaMetadataAccess {
  readonly read: (
    files: readonly string[],
    signal?: AbortSignal,
  ) => Promise<ReadonlyMap<string, MediaInfo>>;
  readonly writeDate: (
    file: string,
    date: DateParts,
    fallbackOffsetMinutes: number,
    signal?: AbortSignal,
  ) => Promise<void>;
  readonly dispose?: () => Promise<void>;
}
