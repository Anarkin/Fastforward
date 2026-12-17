import * as path from 'node:path';
import { Worker } from 'node:worker_threads';
import { appFs } from './appFiles';
import { matchesFilter, searchFilter } from '../shared/filter';
import { matchesIn, type FindRange } from '../shared/textMatches';
import type { SearchOptions } from '../shared/searchOptions';

export type PatternAsk =
  | {
      readonly kind: 'ranges';
      readonly texts: readonly string[];
      readonly query: string;
      readonly options: SearchOptions;
      readonly limit?: number;
      readonly firstStart?: number;
    }
  | {
      readonly kind: 'filter';
      readonly fields: readonly (readonly string[])[];
      readonly query: string;
      readonly options: SearchOptions;
    };

type PatternAnswer =
  | { readonly kind: 'ranges'; readonly ranges: FindRange[][] }
  | { readonly kind: 'filter'; readonly matched: boolean[] };

type Searched<Found> = Found | 'slow' | 'stopped';

export interface PatternSearch {
  readonly ranges: (
    texts: readonly string[],
    query: string,
    options: SearchOptions,
    signal?: AbortSignal,
    limit?: number,
    firstStart?: number,
  ) => Promise<Searched<FindRange[][]>>;
  readonly matching: (
    fields: readonly (readonly string[])[],
    query: string,
    options: SearchOptions,
    signal?: AbortSignal,
  ) => Promise<Searched<boolean[]>>;
  readonly close: () => void;
}

const patternBudgetMillis = 3000;

export function answerTo(ask: PatternAsk): PatternAnswer {
  if (ask.kind === 'ranges') {
    let remaining = ask.limit ?? Infinity;
    const ranges: FindRange[][] = [];
    for (let index = 0; index < ask.texts.length; index++) {
      const text = ask.texts[index] ?? '';
      if (remaining <= 0) {
        ranges.push([]);
        continue;
      }
      const startAt = index === 0 ? (ask.firstStart ?? 0) : 0;
      const found = matchesIn(text, ask.query, ask.options, remaining, startAt);
      ranges.push(found);
      remaining -= found.length;
    }
    return { kind: 'ranges', ranges };
  }
  const filter = searchFilter(ask.query, ask.options);
  return {
    kind: 'filter',
    matched: ask.fields.map((texts) => matchesFilter(filter, ...texts)),
  };
}

type Ask = (
  ask: PatternAsk,
  signal: AbortSignal | undefined,
) => Promise<Searched<PatternAnswer>>;

const rangesOf = (answer: Searched<PatternAnswer>): Searched<FindRange[][]> =>
  typeof answer === 'string'
    ? answer
    : answer.kind === 'ranges'
      ? answer.ranges
      : 'stopped';

const matchedOf = (answer: Searched<PatternAnswer>): Searched<boolean[]> =>
  typeof answer === 'string'
    ? answer
    : answer.kind === 'filter'
      ? answer.matched
      : 'stopped';

const answered: Ask = async (ask, signal) =>
  signal?.aborted === true ? 'stopped' : answerTo(ask);

function searchOf(
  asked: Ask,
  close: () => void,
  isClosed: () => boolean = () => false,
): PatternSearch {
  const by = (options: SearchOptions): Ask =>
    options.regex
      ? asked
      : async (ask, signal) => (isClosed() ? 'stopped' : answered(ask, signal));
  return {
    ranges: (texts, query, options, signal, limit, firstStart) =>
      by(options)(
        {
          kind: 'ranges',
          texts,
          query,
          options,
          ...(limit !== undefined && { limit }),
          ...(firstStart !== undefined && firstStart > 0 && { firstStart }),
        },
        signal,
      ).then(rangesOf),
    matching: (fields, query, options, signal) =>
      by(options)({ kind: 'filter', fields, query, options }, signal).then(
        matchedOf,
      ),
    close,
  };
}

export const inThread: PatternSearch = searchOf(answered, () => undefined);

interface Asked {
  readonly ask: PatternAsk;
  readonly signal: AbortSignal | undefined;
  readonly answered: (answer: Searched<PatternAnswer>) => void;
  cancelQueued?: (() => void) | undefined;
}

export function patternWorker(
  folder: string,
  budget = patternBudgetMillis,
): PatternSearch {
  const file = path.join(folder, 'patternWorker.js');
  if (!appFs.existsSync(file)) {
    return inThread;
  }
  let code: string | undefined;
  let worker: Worker | undefined;
  let running: Asked | undefined;
  let timer: NodeJS.Timeout | undefined;
  let closed = false;
  const queue: Asked[] = [];

  const ended = (answer: Searched<PatternAnswer>, terminate: boolean) => {
    clearTimeout(timer);
    const was = running;
    running = undefined;
    if (terminate && worker !== undefined) {
      void worker.terminate();
      worker = undefined;
    }
    was?.signal?.removeEventListener('abort', onAbort);
    was?.answered(answer);
    next();
  };

  function onAbort() {
    ended('stopped', true);
  }

  const started = (): Worker => {
    code ??= appFs.readFileSync(file, 'utf8');
    const made = new Worker(code, { eval: true });
    made.unref();
    made.on('message', (answer: PatternAnswer) => {
      if (worker === made) {
        ended(answer, false);
      }
    });
    const lost = () => {
      if (worker === made) {
        worker = undefined;
        ended('stopped', false);
      }
    };
    made.on('error', lost);
    made.on('exit', lost);
    return made;
  };

  function next() {
    if (running !== undefined) {
      return;
    }
    for (
      let waiting = queue.shift();
      waiting !== undefined;
      waiting = queue.shift()
    ) {
      waiting.cancelQueued?.();
      waiting.cancelQueued = undefined;
      if (closed || waiting.signal?.aborted === true) {
        waiting.answered('stopped');
        continue;
      }
      running = waiting;
      try {
        worker ??= started();
        waiting.signal?.addEventListener('abort', onAbort, { once: true });
        timer = setTimeout(() => ended('slow', true), budget);
        timer.unref();
        worker.postMessage(waiting.ask);
        return;
      } catch {
        clearTimeout(timer);
        running = undefined;
        if (worker !== undefined) {
          void worker.terminate();
          worker = undefined;
        }
        waiting.signal?.removeEventListener('abort', onAbort);
        waiting.answered('stopped');
      }
    }
  }

  return searchOf(
    (ask, signal) =>
      closed || signal?.aborted === true
        ? Promise.resolve('stopped')
        : new Promise((resolve) => {
            const entry: Asked = { ask, signal, answered: resolve };
            if (signal !== undefined) {
              const onQueuedAbort = () => {
                const index = queue.indexOf(entry);
                if (index !== -1) {
                  queue.splice(index, 1);
                  entry.cancelQueued = undefined;
                  entry.answered('stopped');
                }
              };
              entry.cancelQueued = () =>
                signal.removeEventListener('abort', onQueuedAbort);
              signal.addEventListener('abort', onQueuedAbort, { once: true });
            }
            queue.push(entry);
            next();
          }),
    () => {
      closed = true;
      for (const each of queue.splice(0)) {
        each.cancelQueued?.();
        each.cancelQueued = undefined;
        each.answered('stopped');
      }
      if (running !== undefined) {
        ended('stopped', true);
      }
      void worker?.terminate();
      worker = undefined;
    },
    () => closed,
  );
}
