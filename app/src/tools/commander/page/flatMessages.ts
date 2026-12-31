import type { Entry } from '../shared/protocol';
import type { SearchOptions } from '../../../lib/shared/searchOptions';
import type { Sort } from '../shared/sorts';
import type { FileColors } from '../../../lib/page/fileColors';

export interface FlatChoices {
  readonly sort: Sort;
  readonly showHidden: boolean;
  readonly fileColors: FileColors;
  readonly query: string;
  readonly options: SearchOptions;
}

export interface SlottedFolder {
  readonly under: string;
  readonly entries: readonly Entry[];
  readonly slots: readonly number[];
}

export type ToFlatWorker =
  | {
      readonly type: 'start';
      readonly pane: string;
      readonly walk: number;
      readonly choice: number;
      readonly choices: FlatChoices;
    }
  | {
      readonly type: 'files';
      readonly pane: string;
      readonly walk: number;
      readonly batch: number;
      readonly folders: readonly SlottedFolder[];
      readonly freed: readonly number[];
    }
  | {
      readonly type: 'choose';
      readonly pane: string;
      readonly walk: number;
      readonly choice: number;
      readonly choices: FlatChoices;
    }
  | { readonly type: 'drop'; readonly pane: string };

export interface FromFlatWorker {
  readonly type: 'order';
  readonly pane: string;
  readonly walk: number;
  readonly batch: number;
  readonly choice: number;
  readonly query: string;
  readonly options: SearchOptions;
  readonly order: Uint32Array;
  readonly shown: Uint32Array | undefined;
}
