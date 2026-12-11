import { parentPort, workerData } from 'node:worker_threads';
import { loadKoffi } from '../../../lib/main/unpacked';
import { fileContainsText } from './contentSearch';
import { folderIdOfSync } from './fileIds';
import {
  nodeSearchReader,
  windowsSearchReader,
  type SearchFolderReader,
} from './searchReaders';
import { searchBudgetMillis, walkSearch } from './searchWalk';
import type { SearchWorkerAsk } from './searchWorkers';
import { cloudFilesIn, type CloudFileChecker } from './windowsCloudFilesIn';

function configOf(data: unknown): {
  readonly koffi: string | undefined;
  readonly closing: Int32Array | undefined;
} {
  if (typeof data !== 'object' || data === null) {
    return { koffi: undefined, closing: undefined };
  }
  const koffi: unknown = 'koffi' in data ? data.koffi : undefined;
  const closing: unknown = 'closing' in data ? data.closing : undefined;
  return {
    koffi: typeof koffi === 'string' ? koffi : undefined,
    closing:
      closing instanceof SharedArrayBuffer
        ? new Int32Array(closing)
        : undefined,
  };
}

if (parentPort !== null) {
  const port = parentPort;
  const { koffi, closing } = configOf(workerData);
  const native = koffi === undefined ? undefined : loadKoffi(koffi);
  const read: SearchFolderReader =
    native === undefined ? nodeSearchReader() : windowsSearchReader(native);
  let cloud: CloudFileChecker | undefined;
  const isStreamed = (file: string): boolean => {
    if (native === undefined) {
      return false;
    }
    cloud ??= cloudFilesIn(native);
    return cloud.check(file);
  };
  process.once('exit', () => {
    cloud?.close();
    cloud = undefined;
  });
  port.on('message', (ask: SearchWorkerAsk | null) => {
    if (ask === null) {
      cloud?.close();
      cloud = undefined;
      port.close();
      return;
    }
    const taskStop =
      ask.stop instanceof SharedArrayBuffer
        ? new Int32Array(ask.stop)
        : undefined;
    const stopped = () =>
      (closing !== undefined && Atomics.load(closing, 0) !== 0) ||
      (taskStop !== undefined && Atomics.load(taskStop, 0) !== 0);
    const { contents } = ask.search;
    void walkSearch(
      ask,
      (folder) => read(folder, stopped),
      (file, size) => {
        if (contents === undefined) {
          return 'none';
        }
        if (!ask.search.includeOnline && isStreamed(file)) {
          return 'online';
        }
        return fileContainsText(file, size, contents, ask.codePage, {
          stopped,
        });
      },
      searchBudgetMillis,
      {
        get aborted() {
          return stopped();
        },
      },
      undefined,
      folderIdOfSync,
    ).then((stepped) => port.postMessage(stepped));
  });
}
