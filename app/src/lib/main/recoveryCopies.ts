import * as path from 'node:path';
import { bytesVersion } from './fileVersions';
import { fs } from './files';
import { writeAtomically } from './textFiles';
import { realTimer, type Timer } from './timer';

const copyWait = 1000;
const maxCopyWaitFactor = 5;

export interface RecoveryCopies {
  readonly keep: (key: string, copy: () => unknown) => void;
  readonly drop: (key: string) => void;
  readonly peek: (key: string) => unknown;
  readonly take: (key: string) => unknown;
  readonly flush: () => Promise<void>;
}

const fileOf = (key: string) => `${encodeURIComponent(key)}.json`;

async function copiesLeftIn(folder: string): Promise<Map<string, unknown>> {
  const left = new Map<string, unknown>();
  const names = await fs.promises.readdir(folder).catch(() => []);
  for (const name of names) {
    if (!name.endsWith('.json')) {
      continue;
    }
    try {
      left.set(
        decodeURIComponent(name.slice(0, -'.json'.length)),
        JSON.parse(await fs.promises.readFile(path.join(folder, name), 'utf8')),
      );
    } catch {
      continue;
    }
  }
  return left;
}

export async function recoveryCopies(
  folder: string,
  timer: Timer = realTimer,
  wait = copyWait,
  maxWait = wait * maxCopyWaitFactor,
  now: () => number = Date.now,
): Promise<RecoveryCopies> {
  const left = await copiesLeftIn(folder);
  const pending = new Map<string, () => unknown>();
  const written = new Map<string, string>();
  const generations = new Map<string, number>();
  let writing: Promise<void> = Promise.resolve();
  let cancel: (() => void) | undefined;
  let waitingSince: number | undefined;

  const flush = (): Promise<void> => {
    cancel?.();
    cancel = undefined;
    waitingSince = undefined;
    if (pending.size === 0) {
      return writing;
    }
    const copies = [...pending].map(
      ([key, copy]) => [key, copy, generations.get(key) ?? 0] as const,
    );
    pending.clear();
    writing = writing.then(async () => {
      let madeFolder = false;
      for (const [key, copy, token] of copies) {
        if ((generations.get(key) ?? 0) !== token) {
          continue;
        }
        let json: string | undefined;
        try {
          json = JSON.stringify(copy());
        } catch {
          continue;
        }
        if (json === undefined) {
          continue;
        }
        const digest = bytesVersion(Buffer.from(json));
        if (written.get(key) === digest) {
          continue;
        }
        if (!madeFolder) {
          madeFolder = true;
          await fs.promises
            .mkdir(folder, { recursive: true, mode: 0o700 })
            .catch(() => undefined);
        }
        const ok = await writeAtomically(
          path.join(folder, fileOf(key)),
          json,
        ).then(
          () => true,
          () => false,
        );
        if (ok && (generations.get(key) ?? 0) === token) {
          written.set(key, digest);
        }
      }
    });
    return writing;
  };

  return {
    keep: (key, copy) => {
      left.delete(key);
      pending.set(key, copy);
      const current = now();
      waitingSince ??= current;
      const remaining = Math.max(0, maxWait - (current - waitingSince));
      if (cancel === undefined || remaining > 0) {
        cancel?.();
        cancel = timer(
          () => {
            cancel = undefined;
            waitingSince = undefined;
            void flush();
          },
          Math.min(wait, remaining),
        );
      }
    },
    drop: (key) => {
      pending.delete(key);
      if (pending.size === 0) {
        cancel?.();
        cancel = undefined;
        waitingSince = undefined;
      }
      left.delete(key);
      written.delete(key);
      generations.set(key, (generations.get(key) ?? 0) + 1);
      writing = writing.then(() =>
        fs.promises
          .rm(path.join(folder, fileOf(key)), { force: true })
          .catch(() => undefined),
      );
    },
    peek: (key) => left.get(key),
    take: (key) => {
      const copy = left.get(key);
      left.delete(key);
      return copy;
    },
    flush,
  };
}
