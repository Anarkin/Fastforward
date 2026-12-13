import * as path from 'node:path';
import {
  changeDelay,
  folderIdentity,
  watchFolder,
  type WatchFolder,
} from '../../../lib/main/watch';

function watchInFolder(
  folder: string,
  files: readonly string[],
  onChange: () => void,
  watch: WatchFolder,
): () => void {
  let stopped = false;
  const begin = () => files.map((file) => watch(file, onChange));
  let stops = begin();
  const identitiesNow = async () =>
    (await Promise.all([folder, ...files].map(folderIdentity))).join();
  let identities = identitiesNow();
  const stopFolder = watch(folder, () => {
    const before = identities;
    identities = identitiesNow();
    void Promise.all([before, identities]).then(([was, is]) => {
      if (!stopped && was !== is) {
        for (const stop of stops) {
          stop();
        }
        stops = begin();
        onChange();
      }
    });
  });
  return () => {
    stopped = true;
    for (const stop of [...stops, stopFolder]) {
      stop();
    }
  };
}

export function watchFiles(
  files: readonly string[],
  onChange: () => void,
  delay = changeDelay,
  watch: WatchFolder = watchFolder,
): () => void {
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
  const stops = [
    ...Map.groupBy(new Set(files), (file) => path.dirname(file)),
  ].map(([folder, inside]) => watchInFolder(folder, inside, changed, watch));
  return () => {
    stopped = true;
    clearTimeout(pending);
    for (const stop of stops) {
      stop();
    }
  };
}
