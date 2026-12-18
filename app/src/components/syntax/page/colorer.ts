import { partLines, type CodePart } from './parts';
import { partsAfter, type LineEdit } from './editedParts';
import type { FromSyntax, ToSyntax } from './serving';
import type { LineRanges, SyntaxRange } from './engine';
import type { SyntaxSource } from './sources';

export type { SyntaxSource };

export interface SyntaxPort {
  post(message: ToSyntax): void;
  listen(
    received: (message: FromSyntax) => void,
    failed: (error: unknown) => void,
  ): void;
  close?: () => void;
}

export interface Colorer {
  color(
    sources: readonly SyntaxSource[],
    colored: (
      ranges: readonly (readonly [string, readonly SyntaxRange[]])[],
      generations: Readonly<Record<string, number>>,
    ) => void,
    entire?: (source: number, part: CodePart, generation: number) => void,
    background?: boolean,
  ): () => void;
  code(
    language: string,
    code: string,
    signal?: AbortSignal,
  ): Promise<LineRanges | undefined>;
  colorParts(
    language: string,
    code: string,
    colored: (part: CodePart | undefined) => void,
  ): () => void;
  colorEdited(
    language: string,
    lines: readonly string[],
    colored: (part: CodePart | undefined) => void,
  ): EditedColors;
}

export interface EditedColors {
  edit(from: number, removed: number, lines: readonly string[]): void;
  stop(): void;
}

export function colorerOf(port: SyntaxPort, onFatal?: () => void): Colorer {
  const waiting = new Map<number, (message: FromSyntax) => void>();
  let jobs = 0;
  let dead = false;
  const failAll = (error: unknown) => {
    if (dead) {
      return;
    }
    dead = true;
    const pending = [...waiting.entries()];
    waiting.clear();
    port.close?.();
    onFatal?.();
    for (const [job, notify] of pending) {
      try {
        notify({ type: 'code', job, part: undefined });
      } catch (callbackError) {
        reportError(callbackError);
      }
    }
    reportError(error);
  };
  const colorParts: Colorer['colorParts'] = (language, code, colored) => {
    if (dead) {
      colored(undefined);
      return () => undefined;
    }
    const job = (jobs += 1);
    waiting.set(job, (message) => {
      if (message.type !== 'code') {
        return;
      }
      if (message.part === undefined || message.part.done) {
        waiting.delete(job);
      }
      colored(message.part);
    });
    port.post({ type: 'code', job, language, code });
    return () => {
      if (waiting.delete(job)) {
        port.post({ type: 'stop', job });
      }
    };
  };
  port.listen(
    (message) => {
      if (message.type === 'failed') {
        const error = new Error(message.message);
        if (message.job === undefined) {
          failAll(error);
        } else {
          reportError(error);
        }
      } else {
        waiting.get(message.job)?.(message);
      }
    },
    (error) => failAll(error),
  );
  return {
    colorEdited(language, lines, colored) {
      if (dead) {
        colored(undefined);
        return { edit: () => undefined, stop: () => undefined };
      }
      const job = (jobs += 1);
      let seen = 0;
      let unseen: LineEdit[] = [];
      let stopped = false;
      waiting.set(job, (message) => {
        if (message.type !== 'code') {
          return;
        }
        const { part, edits = seen } = message;
        unseen = unseen.slice(edits - seen);
        seen = edits;
        if (part === undefined) {
          stopped = true;
          unseen = [];
          waiting.delete(job);
          colored(undefined);
          return;
        }
        for (const moved of partsAfter(part, unseen)) {
          colored(moved);
        }
      });
      port.post({ type: 'openLines', job, language, lines });
      return {
        edit: (from, removed, edited) => {
          if (dead || stopped) {
            return;
          }
          unseen.push({ from, removed, added: edited.length });
          port.post({ type: 'editLines', job, from, removed, lines: edited });
        },
        stop: () => {
          stopped = true;
          unseen = [];
          if (waiting.delete(job)) {
            port.post({ type: 'stop', job });
          }
        },
      };
    },
    color(sources, colored, entire, background) {
      if (dead) {
        return () => undefined;
      }
      const job = (jobs += 1);
      waiting.set(job, (message) => {
        if (message.type === 'colors') {
          colored(message.ranges, message.generations);
        } else if (message.type === 'entire') {
          entire?.(message.source, message.part, message.generation);
        } else if (
          message.type === 'done' ||
          (message.type === 'code' && message.part === undefined)
        ) {
          waiting.delete(job);
        }
      });
      port.post({
        type: 'color',
        job,
        sources,
        ...(background === true && { background }),
      });
      return () => {
        if (waiting.delete(job)) {
          port.post({ type: 'stop', job });
        }
      };
    },
    colorParts,
    code(language, code, signal) {
      if (dead || signal?.aborted) {
        return Promise.resolve(undefined);
      }
      return new Promise((resolve) => {
        let lines: LineRanges = [];
        let settled = false;
        let stop: (() => void) | undefined;
        const stopped = () => {
          if (settled) {
            return;
          }
          settled = true;
          stop?.();
          resolve(undefined);
        };
        stop = colorParts(language, code, (part) => {
          if (settled) {
            return;
          }
          if (part !== undefined) {
            lines =
              part.from === 0
                ? partLines(part)
                : [...lines, ...partLines(part)];
          }
          if (part === undefined || part.done) {
            settled = true;
            signal?.removeEventListener('abort', stopped);
            resolve(part === undefined ? undefined : lines);
          }
        });
        if (!settled) {
          signal?.addEventListener('abort', stopped, { once: true });
        }
      });
    },
  };
}

export function workerPort(
  worker: Pick<Worker, 'postMessage' | 'addEventListener'> & {
    readonly terminate?: () => void;
  },
): SyntaxPort {
  return {
    post: (message) => worker.postMessage(message),
    listen: (received, failed) => {
      worker.addEventListener('message', (event: MessageEvent<FromSyntax>) =>
        received(event.data),
      );
      worker.addEventListener('error', (event) => {
        failed(event.error ?? new Error(event.message));
        event.preventDefault();
      });
      worker.addEventListener('messageerror', () => {
        failed(new Error('Syntax worker message could not be deserialized'));
      });
    },
    close: () => worker.terminate?.(),
  };
}

export function sharedColorer(makePort: () => SyntaxPort): {
  readonly current: () => Colorer;
} {
  let active: Colorer | undefined;
  return {
    current: () => {
      if (active === undefined) {
        let made: Colorer | undefined;
        made = colorerOf(makePort(), () => {
          if (active === made) {
            active = undefined;
          }
        });
        active = made;
      }
      return active;
    },
  };
}

const shared = sharedColorer(() =>
  workerPort(
    new Worker(new URL('syntaxWorker.js', location.href), {
      type: 'module',
    }),
  ),
);

export function colorer(): Colorer {
  return shared.current();
}

export function startColorer(): void {
  colorer();
}

export function colorCode(
  language: string,
  code: string,
  signal?: AbortSignal,
): Promise<LineRanges | undefined> {
  return colorer().code(language, code, signal);
}
