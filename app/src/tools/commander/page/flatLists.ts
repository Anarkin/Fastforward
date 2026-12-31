import type { SearchOptions } from '../../../lib/shared/searchOptions';
import { type FlatFolder } from '../shared/protocol';
import { sameSearchOptions } from '../../../lib/shared/searchOptions';
import { sides, type Side } from '../shared/sides';
import { sameGrouping } from '../../../lib/page/fileColors';
import type {
  FlatChoices,
  FromFlatWorker,
  SlottedFolder,
  ToFlatWorker,
} from './flatMessages';
import { flatRowOf, parentRow, type Row } from './listing';
import { filterKey } from './sideFilters';
import type { PaneView } from './paneView';
import type { CommanderView } from './view';

export interface FlatWorker {
  postMessage(message: ToFlatWorker): void;
  onAnswer(listener: (event: { readonly data: FromFlatWorker }) => void): void;
  onError(listener: (event: { readonly error: unknown }) => void): void;
  terminate(): void;
}

export interface FlatBuilt {
  readonly rows: readonly Row[];
  readonly shown:
    | {
        readonly query: string;
        readonly options: SearchOptions;
        readonly rows: readonly Row[];
      }
    | undefined;
  readonly complete: boolean;
}

export interface FlatTiming {
  readonly now: () => number;
  readonly later: (run: () => void, wait: number) => void;
}

const shortestGap = 100;

type FlatRow = ReturnType<typeof flatRowOf>;

interface Kept {
  readonly walk: number;
  readonly parent: boolean;
  readonly bySlot: (FlatRow | undefined)[];
  readonly slotsOf: Map<string, readonly number[]>;
  readonly freeing: { readonly batch: number; readonly slots: number[] }[];
  readonly free: number[];
  sent: number;
  choice: number;
  choices: FlatChoices;
  built: FlatBuilt | undefined;
  waiting: FromFlatWorker | undefined;
  timed: boolean;
  builtAt: number;
  took: number;
}

function sameChoices(one: FlatChoices, other: FlatChoices): boolean {
  return (
    one.sort.column === other.sort.column &&
    one.sort.descending === other.sort.descending &&
    one.sort.groupByColor === other.sort.groupByColor &&
    one.showHidden === other.showHidden &&
    one.query === other.query &&
    sameSearchOptions(one.options, other.options) &&
    sameGrouping(one.fileColors, other.fileColors)
  );
}

const realTiming: FlatTiming = {
  now: () => performance.now(),
  later: (run, wait) => setTimeout(run, wait),
};

export class FlatLists {
  private worker: FlatWorker | undefined;
  private replayed = false;
  private readonly kept = new Map<string, Kept>();

  constructor(
    private readonly create: () => FlatWorker,
    private readonly onBuilt: (pane: string) => void,
    private readonly timing: FlatTiming = realTiming,
    private readonly report: (error: unknown) => void = (error) =>
      reportError(error),
  ) {}

  ensure(
    pane: string,
    walk: number,
    parent: boolean,
    choices: FlatChoices,
  ): void {
    const kept = this.kept.get(pane);
    if (kept?.walk === walk) {
      if (!sameChoices(kept.choices, choices)) {
        kept.choices = choices;
        kept.choice += 1;
        kept.waiting = undefined;
        this.tell({
          type: 'choose',
          pane,
          walk,
          choice: kept.choice,
          choices,
        });
      }
      return;
    }
    this.kept.set(pane, {
      walk,
      parent,
      bySlot: [],
      slotsOf: new Map(),
      freeing: [],
      free: [],
      sent: 0,
      choice: 1,
      choices,
      built: undefined,
      waiting: undefined,
      timed: false,
      builtAt: -Infinity,
      took: 0,
    });
    this.tell({ type: 'start', pane, walk, choice: 1, choices });
  }

  files(pane: string, walk: number, folders: readonly FlatFolder[]): void {
    const kept = this.kept.get(pane);
    if (kept?.walk !== walk) {
      return;
    }
    const batch = ++kept.sent;
    const freed: number[] = [];
    const slotted: SlottedFolder[] = folders.map(({ under, entries }) => {
      for (const slot of kept.slotsOf.get(under) ?? []) {
        freed.push(slot);
      }
      const slots = entries.map((entry) => {
        const row = flatRowOf(entry, under);
        const slot = kept.free.pop();
        if (slot === undefined) {
          return kept.bySlot.push(row) - 1;
        }
        kept.bySlot[slot] = row;
        return slot;
      });
      if (slots.length === 0) {
        kept.slotsOf.delete(under);
      } else {
        kept.slotsOf.set(under, slots);
      }
      return { under, entries, slots };
    });
    if (freed.length > 0) {
      kept.freeing.push({ batch, slots: freed });
    }
    this.tell({ type: 'files', pane, walk, batch, folders: slotted, freed });
  }

  built(pane: string, walk: number): FlatBuilt | undefined {
    const kept = this.kept.get(pane);
    return kept?.walk === walk ? kept.built : undefined;
  }

  panes(): string[] {
    return [...this.kept.keys()];
  }

  drop(pane: string): void {
    if (this.kept.delete(pane)) {
      this.tell({ type: 'drop', pane });
    }
  }

  private tell(message: ToFlatWorker): void {
    if (this.worker === undefined) {
      const worker = this.create();
      worker.onAnswer(({ data }) => {
        this.replayed = false;
        this.answered(data);
      });
      worker.onError(({ error }) => this.lost(worker, error));
      this.worker = worker;
    }
    this.worker.postMessage(message);
  }

  private lost(worker: FlatWorker, error: unknown): void {
    if (this.worker !== worker) {
      return;
    }
    this.report(error);
    worker.terminate();
    this.worker = undefined;
    if (this.replayed) {
      this.replayed = false;
      return;
    }
    this.replayed = true;
    for (const [pane, kept] of this.kept) {
      this.replay(pane, kept);
    }
  }

  private replay(pane: string, kept: Kept): void {
    for (const { slots } of kept.freeing.splice(0)) {
      for (const slot of slots) {
        kept.bySlot[slot] = undefined;
        kept.free.push(slot);
      }
    }
    kept.waiting = undefined;
    const folders = [...kept.slotsOf].map(([under, slots]) => ({
      under,
      slots,
      entries: slots.flatMap((slot) => {
        const row = kept.bySlot[slot];
        return row === undefined ? [] : [row.entry];
      }),
    }));
    kept.choice += 1;
    const { walk, choice, choices } = kept;
    this.tell({ type: 'start', pane, walk, choice, choices });
    this.tell({
      type: 'files',
      pane,
      walk,
      batch: ++kept.sent,
      folders,
      freed: [],
    });
  }

  private answered(answer: FromFlatWorker): void {
    const kept = this.kept.get(answer.pane);
    if (kept?.walk !== answer.walk || kept.choice !== answer.choice) {
      return;
    }
    kept.waiting = answer;
    if (kept.timed) {
      return;
    }
    const wait =
      kept.builtAt + Math.max(shortestGap, 2 * kept.took) - this.timing.now();
    if (wait <= 0) {
      this.build(answer.pane, kept);
      return;
    }
    kept.timed = true;
    this.timing.later(() => {
      kept.timed = false;
      if (this.kept.get(answer.pane) === kept) {
        this.build(answer.pane, kept);
      }
    }, wait);
  }

  private build(pane: string, kept: Kept): void {
    const answer = kept.waiting;
    if (answer === undefined) {
      return;
    }
    kept.waiting = undefined;
    const started = this.timing.now();
    const rowsOf = (slots: Uint32Array) => {
      const rows: Row[] = kept.parent ? [parentRow] : [];
      for (const slot of slots) {
        const row = kept.bySlot[slot];
        if (row !== undefined) {
          rows.push(row);
        }
      }
      return rows;
    };
    kept.built = {
      rows: rowsOf(answer.order),
      shown:
        answer.shown === undefined
          ? undefined
          : {
              query: answer.query,
              options: answer.options,
              rows: rowsOf(answer.shown),
            },
      complete: answer.batch === kept.sent,
    };
    while (
      kept.freeing[0] !== undefined &&
      kept.freeing[0].batch <= answer.batch
    ) {
      for (const slot of kept.freeing[0].slots) {
        kept.bySlot[slot] = undefined;
        kept.free.push(slot);
      }
      kept.freeing.shift();
    }
    kept.builtAt = this.timing.now();
    kept.took = kept.builtAt - started;
    this.onBuilt(pane);
  }
}

export function searchListKey(tab: string, side: Side): string {
  return `search ${filterKey(tab, side)}`;
}

export function flatPanesOf({ tab, panes, kept }: CommanderView): Set<string> {
  const flat = new Set<string>();
  const add = (
    each: string | undefined,
    sidesOf: Readonly<Record<Side, PaneView | undefined>>,
  ) => {
    for (const side of sides) {
      if (each === undefined) {
        continue;
      }
      if (sidesOf[side]?.flat !== undefined) {
        flat.add(filterKey(each, side));
      }
      if (sidesOf[side]?.search !== undefined) {
        flat.add(searchListKey(each, side));
      }
    }
  };
  add(tab, panes);
  for (const [each, away] of kept) {
    if (each !== tab) {
      add(each, away.panes);
    }
  }
  return flat;
}
