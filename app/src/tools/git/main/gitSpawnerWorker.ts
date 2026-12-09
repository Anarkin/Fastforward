import { parentPort, workerData } from 'node:worker_threads';
import { ownPropertyOf } from '../../../lib/shared/objects';
import { serveGitSpawns } from './gitSpawner';
import { processHolderAt } from '../../../lib/main/processHold';

if (parentPort !== null) {
  const koffi = ownPropertyOf(workerData, 'koffi');
  serveGitSpawns(
    parentPort,
    processHolderAt(typeof koffi === 'string' ? koffi : undefined),
  );
}
