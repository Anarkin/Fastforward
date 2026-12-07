import { createHash } from 'node:crypto';
import { hasCode, messageOf } from '../../lib/shared/errors';
import { ownPropertyOf } from '../../lib/shared/objects';
import { toolSettingProblems } from '../shared/tools';
import { strings } from '../../lib/shared/strings';
import type { Sentence } from '../../lib/shared/sentences';
import type { TextView } from '../shared/views';
import { isObject, type JsonObject } from '../../lib/main/json';
import { readText } from './readText';
import { heldRetries, writeAtomically } from '../../lib/main/textFiles';
import { isHeld } from '../../lib/main/fileSaving';
import { fs } from '../../lib/main/files';
import { merge, mergeSettings } from './settingsMerge';
import { same, valueAt, withValue } from './settingsPaths';
import type { Settings } from './settings';

export class UserSettings {
  private current: Settings;
  private inMemory: JsonObject = {};
  private broken = false;
  private issues: readonly Sentence[] = [];
  private writing: Promise<void> = Promise.resolve();
  private saveToken = 0;
  private readonly unsaved = new Map<
    string,
    {
      readonly keys: readonly string[];
      readonly value: unknown;
      readonly token: number;
    }
  >();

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

  replaceDefaults(defaults: Settings): boolean {
    const before = JSON.stringify([this.base, this.current, this.issues]);
    this.base = defaults;
    this.read();
    return JSON.stringify([this.base, this.current, this.issues]) !== before;
  }

  reload(): boolean {
    const before = JSON.stringify([this.current, this.issues]);
    this.read();
    return JSON.stringify([this.current, this.issues]) !== before;
  }

  private read(): void {
    if (this.file === undefined) {
      const { settings, problems } = mergeSettings(this.base, this.inMemory);
      this.current = settings;
      this.issues = [...problems, ...toolSettingProblems(settings.tools)];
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
      this.current = this.withUnsaved(this.base);
      this.issues = [];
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
    const { settings, problems } = mergeSettings(this.base, parsed);
    this.current = this.withUnsaved(settings);
    this.broken = !isObject(parsed);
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
    const written = ownPropertyOf(
      JSON.parse(JSON.stringify({ value })),
      'value',
    );
    const problems: Sentence[] = [];
    const settings = merge(
      this.current,
      withValue({}, keys, written),
      '',
      problems,
    );
    if (written === undefined || problems.length > 0) {
      return Promise.resolve();
    }
    this.current = settings;
    const file = this.file;
    if (file === undefined) {
      this.inMemory = this.withSetting(this.inMemory, keys, value);
      return Promise.resolve();
    }
    if (this.broken) {
      return Promise.resolve();
    }
    const key = keys.join('.');
    const token = ++this.saveToken;
    this.unsaved.set(key, { keys, value, token });
    this.writing = this.writing
      .catch(() => undefined)
      .then(async () => {
        try {
          const saved = await writtenOver(file, (latest) =>
            this.withSetting(latest, keys, value),
          );
          if (this.unsaved.get(key)?.token === token) {
            this.unsaved.delete(key);
          }
          if (!saved) {
            this.read();
          }
        } catch (error) {
          if (this.unsaved.get(key)?.token === token) {
            this.unsaved.delete(key);
          }
          this.read();
          throw error;
        }
      });
    return this.writing;
  }

  private withUnsaved(settings: Settings): Settings {
    let overrides: JsonObject = {};
    for (const { keys, value } of this.unsaved.values()) {
      overrides = withValue(overrides, keys, value);
    }
    return merge(settings, overrides, '', []);
  }

  saved(): Promise<void> {
    return this.writing.catch(() => undefined);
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
