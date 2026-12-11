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
  readonly copyMetadata?: (
    source: string,
    target: string,
    size: { readonly width: number; readonly height: number },
    signal?: AbortSignal,
  ) => Promise<void>;
  readonly dispose?: () => Promise<void>;
}
