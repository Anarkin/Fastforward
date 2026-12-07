import { createRequire } from 'node:module';
import { parentPort, workerData } from 'node:worker_threads';
import type { load } from 'koffi';
import { folderIdOfSync } from './fileIds';
import { walkFolders } from './sizeWalk';
import type { SizeWorkerAsk } from './sizeWorkers';
import {
  nodeSizeReader,
  windowsSizeReader,
  type FolderReader,
} from './sizeReaders';

const budgetMillis = 50;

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

function readerFor(koffi: string | undefined): FolderReader {
  if (koffi === undefined) {
    return nodeSizeReader();
  }
  const loaded: { readonly load: typeof load } = createRequire(koffi)(koffi);
  return windowsSizeReader(loaded);
}

if (parentPort !== null) {
  const port = parentPort;
  const { koffi, closing } = configOf(workerData);
  const read = readerFor(koffi);
  port.on('message', (walk: SizeWorkerAsk) => {
    const taskStop =
      walk.stop instanceof SharedArrayBuffer
        ? new Int32Array(walk.stop)
        : undefined;
    const stopped = () =>
      (closing !== undefined && Atomics.load(closing, 0) !== 0) ||
      (taskStop !== undefined && Atomics.load(taskStop, 0) !== 0);
    void walkFolders(
      walk,
      (folder) => read(folder, stopped),
      budgetMillis,
      {
        get aborted() {
          return stopped();
        },
      },
      undefined,
      folderIdOfSync,
    ).then((walked) => port.postMessage(walked));
  });
}
