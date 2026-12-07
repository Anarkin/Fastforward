import { messageOf } from '../../lib/shared/errors';
import { fs } from '../../lib/main/files';
import { isObject } from '../../lib/main/json';
import { readText } from './readText';
import { isHeld } from '../../lib/main/fileSaving';
import { writeAtomically } from '../../lib/main/textFiles';
import { strings } from '../../lib/shared/strings';
import type { Sentence } from '../../lib/shared/sentences';

export interface Store {
  get(key: string): unknown;
  update(key: string, value: unknown): Promise<void>;
}

interface Change {
  readonly keys: readonly string[];
  readonly value: unknown;
}

function changesOf(
  keys: readonly string[],
  before: unknown,
  after: unknown,
): Change[] {
  if (!isObject(after) || (before !== undefined && !isObject(before))) {
    return [{ keys, value: after }];
  }
  const was = isObject(before) ? before : {};
  return [...new Set([...Object.keys(was), ...Object.keys(after)])]
    .filter((key) => was[key] !== after[key])
    .flatMap((key) => changesOf([...keys, key], was[key], after[key]));
}

function withChange(
  values: Record<string, unknown>,
  { keys, value }: Change,
): Record<string, unknown> {
  const [key, ...rest] = keys;
  if (key === undefined) {
    return values;
  }
  const result = { ...values };
  const inner =
    rest.length === 0
      ? value
      : withChange(isObject(values[key]) ? values[key] : {}, {
          keys: rest,
          value,
        });
  if (inner === undefined) {
    delete result[key];
  } else {
    result[key] = inner;
  }
  return result;
}

export class JsonFileStore implements Store {
  readonly problems: readonly Sentence[];
  private values: Record<string, unknown>;
  private unreadable: boolean;
  private unwritten: boolean;
  private readonly changedUnread = new Map<string, Change>();
  private writing: Promise<void> = Promise.resolve();
  private waiting = false;
  private written: string | undefined;

  constructor(
    private readonly file: string,
    private readonly read: Reader = readText,
    initial: ReadResult = parseJson(file, read(file)),
  ) {
    const { values, problem, absent, text } = initial;
    this.values = values ?? {};
    this.written = text;
    this.unreadable = values === undefined;
    this.unwritten = absent === true;
    this.problems = problem === undefined ? [] : [problem];
  }

  static async open(
    file: string,
    read: Reader = readText,
    pause: (ms: number) => Promise<void> = delay,
  ): Promise<JsonFileStore> {
    let text = read(file);
    for (let tried = 1; tried < heldAtStart.tries && isHeld(text); tried += 1) {
      await pause(heldAtStart.every);
      text = read(file);
    }
    return new JsonFileStore(file, read, parseJson(file, text));
  }

  get readable(): boolean {
    return !this.unreadable;
  }

  get(key: string): unknown {
    return this.values[key];
  }

  update(key: string, value: unknown): Promise<void> {
    if (this.unreadable || this.unwritten) {
      this.changeUnread(key, value);
    } else if (value === undefined) {
      delete this.values[key];
    } else {
      this.values[key] = value;
    }
    return this.save();
  }

  private save(): Promise<void> {
    if (!this.waiting && !this.unreadable) {
      this.waiting = true;
      this.writing = this.writing
        .catch(() => undefined)
        .then(() => {
          this.waiting = false;
          const text = JSON.stringify(this.values, undefined, 2);
          if (text === this.written) {
            return undefined;
          }
          return writeAtomically(this.file, text).then(() => {
            this.written = text;
            this.unwritten = false;
            this.changedUnread.clear();
          });
        });
    }
    return this.writing;
  }

  saved(): Promise<void> {
    return this.writing.catch(() => undefined);
  }

  private changeUnread(key: string, value: unknown): void {
    for (const change of changesOf([key], this.values[key], value)) {
      const id = JSON.stringify(change.keys);
      this.changedUnread.delete(id);
      this.changedUnread.set(id, change);
    }
    const { values, absent } = parseJson(this.file, this.read(this.file));
    this.unreadable = values === undefined;
    this.values = [...this.changedUnread.values()].reduce(
      withChange,
      values ?? {},
    );
    if (!this.unreadable && !(this.unwritten && absent === true)) {
      this.unwritten = false;
      this.changedUnread.clear();
    }
  }
}

type Reader = (file: string) => string | Error | undefined;

interface ReadResult {
  readonly values: Record<string, unknown> | undefined;
  readonly problem?: Sentence;
  readonly absent?: true;
  readonly text?: string;
}

const heldAtStart = { tries: 20, every: 100 };

const delay = (ms: number): Promise<void> =>
  new Promise((resolve) => {
    setTimeout(resolve, ms);
  });

function parseJson(file: string, text: ReturnType<Reader>): ReadResult {
  if (text === undefined) {
    return { values: {}, absent: true };
  }
  if (text instanceof Error) {
    return {
      values: undefined,
      problem: strings.state.unreadable(text.message),
    };
  }
  try {
    const parsed: unknown = JSON.parse(text);
    if (isObject(parsed)) {
      return { values: { ...parsed }, text };
    }
  } catch {}
  const copy = `${file}.corrupt`;
  try {
    fs.copyFileSync(file, copy);
  } catch (error) {
    return {
      values: {},
      problem: strings.state.notPutAside(messageOf(error)),
    };
  }
  return { values: {}, problem: strings.state.putAside(copy) };
}
