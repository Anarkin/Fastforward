import { startWatching, type StartWatching } from '../../../lib/main/watch';
import * as path from 'node:path';

const changeDelay = 100;

const defaultCaseInsensitive =
  process.platform === 'win32' || process.platform === 'darwin';

const fold = (value: string, caseInsensitive: boolean): string =>
  caseInsensitive ? value.normalize('NFC').toLowerCase() : value;

export function watchFiles(
  files: readonly string[],
  onChange: () => void,
  onFailed: (error: unknown) => void,
  delay = changeDelay,
  options: {
    readonly caseInsensitive?: boolean;
    readonly start?: StartWatching;
  } = {},
): () => void {
  const caseInsensitive = options.caseInsensitive ?? defaultCaseInsensitive;
  const start = options.start ?? startWatching;
  let pending: NodeJS.Timeout | undefined;
  let stopped = false;
  const changed = () => {
    if (!stopped) {
      pending ??= setTimeout(() => {
        pending = undefined;
        onChange();
      }, delay);
    }
  };
  const folders = Map.groupBy(files, (file) =>
    fold(path.dirname(file), caseInsensitive),
  );
  const watchers = [...folders.values()].flatMap((inside) => {
    const first = inside[0];
    if (first === undefined) {
      return [];
    }
    const folder = path.dirname(first);
    const names = new Set(
      inside.map((file) => fold(path.basename(file), caseInsensitive)),
    );
    try {
      const watcher = start(folder, (_event, name) => {
        if (name === null || names.has(fold(name, caseInsensitive))) {
          changed();
        }
      });
      watcher.on('error', (error) => {
        onFailed(error);
        changed();
      });
      return [watcher];
    } catch (error) {
      onFailed(error);
      return [];
    }
  });
  return () => {
    stopped = true;
    clearTimeout(pending);
    for (const watcher of watchers) {
      watcher.close();
    }
  };
}
