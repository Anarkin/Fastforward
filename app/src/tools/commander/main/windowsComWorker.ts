import { parentPort, workerData } from 'node:worker_threads';
import { loadKoffi } from '../../../lib/main/unpacked';
import { messageOf } from '../../../lib/shared/errors';
import { ownPropertyOf } from '../../../lib/shared/objects';
import { cloudFilesIn, type CloudFileChecker } from './windowsCloudFilesIn';
import { windowsComAskOf, type WindowsComAnswer } from './windowsComAsks';
import { knownFoldersIn } from './windowsKnownFoldersIn';
import { recycleBinIn, type WindowsRecycleBin } from './windowsRecycleBinIn';

if (parentPort !== null) {
  const port = parentPort;
  const where = ownPropertyOf(workerData, 'koffi');
  if (typeof where === 'string') {
    const native = loadKoffi(where);
    let known: ((name: string) => string | undefined) | undefined;
    let cloud: CloudFileChecker | undefined;
    let bin: WindowsRecycleBin | undefined;
    const cleanup = () => {
      const active = cloud;
      cloud = undefined;
      active?.close();
    };
    process.once('exit', cleanup);
    port.on('message', (raw: unknown) => {
      const ask = windowsComAskOf(raw);
      if (ask === undefined) {
        return;
      }
      if (ask.kind === 'close') {
        cleanup();
        port.close();
        return;
      }
      try {
        if (ask.kind === 'knownFolder') {
          known ??= knownFoldersIn(native);
          const answer: WindowsComAnswer = {
            id: ask.id,
            kind: 'knownFolder',
            folder: known(ask.name),
          };
          port.postMessage(answer);
          return;
        }
        if (ask.kind === 'queryRecycleBin') {
          bin ??= recycleBinIn(native);
          const answer: WindowsComAnswer = {
            id: ask.id,
            kind: 'queryRecycleBin',
            summary: bin.query(),
          };
          port.postMessage(answer);
          return;
        }
        if (ask.kind === 'emptyRecycleBin') {
          bin ??= recycleBinIn(native);
          const answer: WindowsComAnswer = {
            id: ask.id,
            kind: 'emptyRecycleBin',
            result: bin.empty(),
          };
          port.postMessage(answer);
          return;
        }
        cloud ??= cloudFilesIn(native);
        const answer: WindowsComAnswer = {
          id: ask.id,
          kind: 'googleDriveStream',
          streamed: cloud.check(ask.file),
        };
        port.postMessage(answer);
      } catch (error) {
        const answer: WindowsComAnswer = {
          id: ask.id,
          kind: 'failed',
          message: messageOf(error),
        };
        port.postMessage(answer);
      }
    });
  }
}
