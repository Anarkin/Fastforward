import * as os from 'node:os';
import { spawn } from 'node-pty';
import { flowLimits } from './flowControl';
import type { HostCommand } from './hostProtocol';
import { PtyHost } from './sessions';
import { spawnedWith } from './spawnedPty';
import { realTimer } from '../../../lib/main/timer';
import { windowsPtyOf } from './windowsPty';

const parent = process.parentPort;

const host = new PtyHost(
  spawnedWith(spawn),
  (event) => parent.postMessage(event),
  flowLimits,
  realTimer,
  windowsPtyOf(process.platform, os.release()),
);

let disposed = false;

function shutdown(): void {
  if (disposed) {
    return;
  }
  disposed = true;
  try {
    host.dispose();
  } finally {
    process.exit(0);
  }
}

process.once('SIGTERM', shutdown);
process.once('SIGINT', shutdown);

parent.on('message', ({ data }: { data: HostCommand }) => {
  if (data.type === 'dispose') {
    shutdown();
    return;
  }
  host.receive(data);
});
