import { errorText } from '../../../lib/page/errors';
import { languageIds } from '../../../lib/page/languages';
import { packedPart, type CodePart } from './parts';
import type { SyntaxRange } from './engine';
import { generationOf } from './grammars';
import { startColoring, type SyntaxSource } from './sources';
import { colorCode } from './codeColors';
import { type EditedColoring, colorEdited } from './editedColors';

export type ToSyntax =
  | {
      readonly type: 'color';
      readonly job: number;
      readonly sources: readonly SyntaxSource[];
      readonly background?: true;
    }
  | { readonly type: 'stop'; readonly job: number }
  | {
      readonly type: 'code';
      readonly job: number;
      readonly language: string;
      readonly code: string;
    }
  | {
      readonly type: 'openLines';
      readonly job: number;
      readonly language: string;
      readonly lines: readonly string[];
    }
  | {
      readonly type: 'editLines';
      readonly job: number;
      readonly from: number;
      readonly removed: number;
      readonly lines: readonly string[];
    };

export type FromSyntax =
  | {
      readonly type: 'colors';
      readonly job: number;
      readonly generations: Readonly<Record<string, number>>;
      readonly ranges: readonly (readonly [string, readonly SyntaxRange[]])[];
    }
  | {
      readonly type: 'entire';
      readonly job: number;
      readonly generation: number;
      readonly source: number;
      readonly part: CodePart;
    }
  | {
      readonly type: 'code';
      readonly job: number;
      readonly part: CodePart | undefined;
      readonly edits?: number;
    }
  | { readonly type: 'done'; readonly job: number }
  | {
      readonly type: 'failed';
      readonly message: string;
      readonly job?: number;
    };

class ChangedRanges extends Map<string, readonly SyntaxRange[]> {
  readonly changed = new Map<string, readonly SyntaxRange[]>();

  override set(key: string, ranges: readonly SyntaxRange[]): this {
    this.changed.set(key, ranges);
    return super.set(key, ranges);
  }
}

const resolveLanguage = (language: string): string =>
  languageIds.get(language.toLowerCase()) ?? language;

export function serveColoring(
  post: (message: FromSyntax) => void,
  later: (run: () => void) => void = (run) => setTimeout(run),
): (message: ToSyntax) => void {
  const jobs = new Map<number, () => void>();
  let foregroundSlices = 0;
  const inForeground = (run: () => void) => {
    foregroundSlices += 1;
    later(() => {
      foregroundSlices -= 1;
      run();
    });
  };
  const inBackground = (run: () => void) =>
    later(() => (foregroundSlices > 0 ? inBackground(run) : run()));
  const edited = new Map<number, EditedColoring>();
  const stop = (job: number) => {
    jobs.get(job)?.();
    jobs.delete(job);
    edited.delete(job);
  };
  const failed = (job: number, error: unknown) => {
    stop(job);
    post({ type: 'failed', message: errorText(error), job });
    post({ type: 'code', job, part: undefined });
  };
  const guarded =
    (job: number, schedule: (run: () => void) => void) => (run: () => void) =>
      schedule(() => {
        try {
          run();
        } catch (error) {
          failed(job, error);
        }
      });
  const start = (message: Exclude<ToSyntax, { type: 'stop' }>) => {
    const { job } = message;
    if (message.type !== 'editLines') {
      stop(job);
    }
    if (message.type === 'openLines') {
      let edits = 0;
      let ended = false;
      const session = colorEdited(
        message.language,
        message.lines,
        (part) => {
          if (part === undefined) {
            ended = true;
            jobs.delete(job);
            edited.delete(job);
          }
          post({ type: 'code', job, part, edits });
        },
        guarded(job, inForeground),
        (error) => failed(job, error),
      );
      if (!ended) {
        edited.set(job, {
          edit: (from, removed, lines) => {
            edits += 1;
            session.edit(from, removed, lines);
          },
          stop: () => session.stop(),
        });
        jobs.set(job, () => session.stop());
      }
    } else if (message.type === 'editLines') {
      edited.get(job)?.edit(message.from, message.removed, message.lines);
    } else if (message.type === 'color') {
      const { sources } = message;
      const languages = [
        ...new Set(sources.map(({ language }) => resolveLanguage(language))),
      ];
      const ranges = new ChangedRanges();
      const publish = () => {
        if (ranges.changed.size > 0) {
          post({
            type: 'colors',
            job,
            generations: Object.fromEntries(
              languages.map((language) => [language, generationOf(language)]),
            ),
            ranges: [...ranges.changed],
          });
          ranges.changed.clear();
        }
      };
      let finished = false;
      const stopColoring = startColoring(
        sources,
        ranges,
        publish,
        guarded(job, message.background ? inBackground : inForeground),
        (source, lines) =>
          post({
            type: 'entire',
            job,
            generation: generationOf(resolveLanguage(sources[source].language)),
            source,
            part: packedPart(lines, 0, true),
          }),
        (error) => failed(job, error),
        () => {
          finished = true;
          jobs.delete(job);
          post({ type: 'done', job });
        },
      );
      if (!finished) {
        jobs.set(job, stopColoring);
      }
    } else {
      let finished = false;
      const stopCoding = colorCode(
        message.language,
        message.code,
        (part) => {
          if (part === undefined || part.done) {
            finished = true;
            jobs.delete(job);
          }
          post({ type: 'code', job, part });
        },
        guarded(job, inForeground),
        (error) => failed(job, error),
      );
      if (!finished) {
        jobs.set(job, stopCoding);
      }
    }
  };
  return (message) => {
    if (message.type === 'stop') {
      stop(message.job);
      return;
    }
    try {
      start(message);
    } catch (error) {
      failed(message.job, error);
    }
  };
}

export function sendUncaught(
  post: (message: FromSyntax) => void,
): (event: Pick<ErrorEvent, 'error' | 'message' | 'preventDefault'>) => void {
  return (event) => {
    post({ type: 'failed', message: errorText(event.error ?? event.message) });
    event.preventDefault();
  };
}
