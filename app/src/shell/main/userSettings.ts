import { createHash } from 'node:crypto';
import { hasCode, messageOf } from '../../lib/shared/errors';
import { ownPropertyOf } from '../../lib/shared/objects';
import { toolSettingProblems, toolSettingWarnings } from '../shared/tools';
import { strings } from '../../lib/shared/strings';
import { plainOf, type Sentence } from '../../lib/shared/sentences';
import type { Shape } from '../../lib/shared/shapes';
import type { TextView } from '../shared/views';
import { isObject, type JsonObject } from '../../lib/main/json';
import { readText } from './readText';
import { heldRetries, writeAtomically } from '../../lib/main/textFiles';
import { isHeld } from '../../lib/main/fileSaving';
import { fs } from '../../lib/main/files';
import { mergeSettings } from './settingsMerge';
import { nested, same, valueAt, withValue } from './settingsPaths';
import { settingLeaves, type Settings } from './settings';

export interface SettingValue {
  readonly keys: readonly string[];
  readonly value: unknown;
}

export interface KnownSetting extends SettingValue {
  readonly shape: Shape;
  readonly usual: unknown;
  readonly problems: readonly Sentence[];
  readonly warnings: readonly Sentence[];
}

export interface SettingsChange {
  readonly problems: readonly Sentence[];
  readonly kept?: Sentence;
  readonly saving: Promise<void>;
  readonly persisted: Promise<boolean>;
}

export class UserSettings {
  private current: Settings;
  private written: JsonObject = {};
  private broken = false;
  private issues: readonly Sentence[] = [];
  private writing: Promise<void> = Promise.resolve();
  private saveToken = 0;
  private readonly unsaved = new Map<
    string,
    SettingValue & { readonly token: number }
  >();
  private readonly listeners = new Set<() => void>();

  constructor(
    private base: Settings,
    private readonly file?: string,
  ) {
    this.current = base;
    this.read();
  }

  get defaults(): Settings {
    return this.base;
  }

  get settings(): Settings {
    return this.current;
  }

  get problems(): readonly Sentence[] {
    return this.issues;
  }

  get changeable(): boolean {
    return !this.broken;
  }

  known(): readonly KnownSetting[] {
    const warnings = toolSettingWarnings(this.current.tools);
    return settingLeaves(this.base).map(({ keys, shape }) => ({
      keys,
      shape,
      value: valueAt(this.current, keys),
      usual: valueAt(this.base, keys),
      problems: this.problemsAt(keys),
      warnings: warnings.get(keys.join('.')) ?? [],
    }));
  }

  private problemsAt(keys: readonly string[]): readonly Sentence[] {
    const value = valueAt(this.written, keys);
    return value === undefined
      ? []
      : mergeSettings(this.base, nested(keys, value)).problems;
  }

  listen(listener: () => void): () => void {
    this.listeners.add(listener);
    return () => {
      this.listeners.delete(listener);
    };
  }

  replaceDefaults(defaults: Settings): boolean {
    return this.readAgain(() => {
      this.base = defaults;
    });
  }

  reload(): boolean {
    return this.readAgain();
  }

  private readAgain(first?: () => void): boolean {
    const state = () => JSON.stringify([this.base, this.current, this.issues]);
    const before = state();
    first?.();
    this.read();
    const changed = state() !== before;
    if (changed) {
      this.tell();
    }
    return changed;
  }

  private tell(): void {
    for (const listener of this.listeners) {
      listener();
    }
  }

  private read(): void {
    if (this.file === undefined) {
      this.take(this.written);
      return;
    }
    const text = readTextWithRetries(this.file);
    this.broken = false;
    if (text instanceof Error) {
      this.broken = true;
      this.issues = [strings.settings.unreadable(text.message)];
      return;
    }
    if (text === undefined || text.trim() === '') {
      this.take(this.withUnsaved({}));
      return;
    }
    let parsed: unknown;
    try {
      parsed = JSON.parse(text);
    } catch (error) {
      this.broken = true;
      this.issues = [strings.settings.invalid(messageOf(error))];
      return;
    }
    if (isObject(parsed)) {
      this.take(this.withUnsaved(parsed));
      return;
    }
    this.take(this.withUnsaved({}));
    this.broken = true;
    this.issues = [strings.settings.notObject, ...this.issues];
  }

  private take(written: JsonObject): void {
    const { settings, problems } = mergeSettings(this.base, written);
    this.written = written;
    this.current = settings;
    this.issues = [...problems, ...toolSettingProblems(settings.tools)];
  }

  set<K extends keyof Settings>(key: K, value: Settings[K]): Promise<void> {
    return this.update([key], value);
  }

  setIn<
    T extends keyof Settings['tools'],
    K extends keyof Settings['tools'][T] & string,
  >(tool: T, key: K, value: Settings['tools'][T][K]): Promise<void> {
    return this.update(['tools', tool, key], value);
  }

  setTabs<K extends keyof Settings['tabs']>(
    key: K,
    value: Settings['tabs'][K],
  ): Promise<void> {
    return this.update(['tabs', key], value);
  }

  setText<K extends keyof TextView>(key: K, value: TextView[K]): Promise<void> {
    return this.update(['text', key], value);
  }

  private update(keys: readonly string[], value: unknown): Promise<void> {
    const { kept, saving } = this.change([{ keys, value }]);
    return kept === undefined
      ? saving
      : Promise.reject(new Error(plainOf(kept)));
  }

  private wrongListAt({ keys, value }: SettingValue): Sentence | undefined {
    const written = valueAt(this.written, keys);
    return Array.isArray(written) &&
      written.length > 0 &&
      !same(value, valueAt(this.base, keys)) &&
      this.problemsAt(keys).length > 0
      ? strings.settings.wrongListKept(keys.join('.'))
      : undefined;
  }

  change(changes: readonly SettingValue[]): SettingsChange {
    const problems: Sentence[] = [];
    for (const { keys, value } of changes) {
      const plain = ownPropertyOf(
        JSON.parse(JSON.stringify({ value })),
        'value',
      );
      if (plain === undefined) {
        return {
          problems,
          saving: Promise.resolve(),
          persisted: Promise.resolve(true),
        };
      }
      problems.push(...mergeSettings(this.base, nested(keys, plain)).problems);
    }
    if (changes.length === 0 || problems.length > 0) {
      return {
        problems,
        saving: Promise.resolve(),
        persisted: Promise.resolve(true),
      };
    }
    const kept = changes
      .map((each) => this.wrongListAt(each))
      .find((each) => each !== undefined);
    if (kept !== undefined) {
      return {
        problems: [kept],
        kept,
        saving: Promise.resolve(),
        persisted: Promise.resolve(true),
      };
    }
    const { broken, issues } = this;
    this.take(this.withSettings(this.written, changes));
    if (broken) {
      this.issues = issues;
    }
    const saved = broken ? Promise.resolve(true) : this.save(changes);
    const saving = saved.then(() => undefined);
    const persisted = saved.catch(() => false);
    this.tell();
    return { problems, saving, persisted };
  }

  private save(changes: readonly SettingValue[]): Promise<boolean> {
    const { file } = this;
    if (file === undefined) {
      return Promise.resolve(true);
    }
    const token = ++this.saveToken;
    for (const change of changes) {
      this.unsaved.set(change.keys.join('.'), { ...change, token });
    }
    const settled = () => {
      for (const { keys } of changes) {
        const key = keys.join('.');
        if (this.unsaved.get(key)?.token === token) {
          this.unsaved.delete(key);
        }
      }
    };
    const saved = this.writing
      .catch(() => undefined)
      .then(async (): Promise<boolean> => {
        try {
          const ok = await writtenOver(file, (latest) =>
            this.withSettings(latest, changes),
          );
          settled();
          if (!ok) {
            this.readAgain();
          }
          return ok;
        } catch (error) {
          settled();
          this.readAgain();
          throw error;
        }
      });
    this.writing = saved.then(
      () => undefined,
      () => undefined,
    );
    return saved;
  }

  private withUnsaved(written: JsonObject): JsonObject {
    return this.withSettings(written, [...this.unsaved.values()]);
  }

  private withSettings(
    written: JsonObject,
    changes: readonly SettingValue[],
  ): JsonObject {
    return changes.reduce(
      (json, { keys, value }) => this.withSetting(json, keys, value),
      written,
    );
  }

  saved(): Promise<void> {
    return this.writing.catch(() => undefined);
  }

  afterSaved(action: () => Promise<void>): Promise<void> {
    const run = this.writing.catch(() => undefined).then(action);
    this.writing = run.catch(() => undefined);
    return run;
  }

  private withSetting(
    written: JsonObject,
    keys: readonly string[],
    value: unknown,
  ): JsonObject {
    return withValue(
      written,
      keys,
      same(value, valueAt(this.base, keys)) ? undefined : value,
    );
  }
}

const readHeldRetries: readonly number[] = [10, 20, 40];

const waitLock = new Int32Array(new SharedArrayBuffer(4));

function readTextWithRetries(file: string): string | Error | undefined {
  let text = readText(file);
  for (const delay of readHeldRetries) {
    if (!(text instanceof Error) || !isHeld(text)) {
      return text;
    }
    Atomics.wait(waitLock, 0, 0, delay);
    text = readText(file);
  }
  return text;
}

function writtenIn(file: string): JsonObject | undefined {
  const text = readText(file);
  if (text instanceof Error) {
    if (isHeld(text)) {
      throw text;
    }
    return undefined;
  }
  if (text === undefined || text.trim() === '') {
    return {};
  }
  try {
    const parsed: unknown = JSON.parse(text);
    return isObject(parsed) ? parsed : undefined;
  } catch {
    return undefined;
  }
}

class ChangedMeanwhile extends Error {}

async function stampOf(file: string): Promise<string | undefined> {
  try {
    const [{ size, mtimeNs, ino }, bytes] = await Promise.all([
      fs.promises.stat(file, { bigint: true }),
      fs.promises.readFile(file),
    ]);
    const digest = createHash('sha256').update(bytes).digest('hex');
    return `${size} ${mtimeNs} ${ino} ${digest}`;
  } catch (error) {
    if (isHeld(error)) {
      throw error;
    }
    return undefined;
  }
}

async function writtenOver(
  file: string,
  changed: (latest: JsonObject) => JsonObject,
): Promise<boolean> {
  for (const delay of [...heldRetries, undefined]) {
    try {
      const stamp = await stampOf(file);
      const latest = writtenIn(file);
      if (latest === undefined) {
        return false;
      }
      await writeAtomically(
        file,
        `${JSON.stringify(changed(latest), undefined, 2)}\n`,
        [],
        async (target) => {
          if ((await stampOf(target)) !== stamp) {
            throw new ChangedMeanwhile();
          }
        },
      );
      return true;
    } catch (error) {
      if (
        delay === undefined ||
        !(
          isHeld(error) ||
          error instanceof ChangedMeanwhile ||
          hasCode(error, 'EEXIST')
        )
      ) {
        throw error;
      }
    }
    await new Promise((resolve) => setTimeout(resolve, delay));
  }
  return false;
}
