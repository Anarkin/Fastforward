import type { TransferCommand } from './transferProtocol';
import { transferServer } from './transferServer';

process.noAsar = true;

const parent = process.parentPort;

let started = false;
let finished = false;
let disposing = false;

const receive = transferServer((event) => {
  if (event.type === 'done') {
    finished = true;
  }
  if (!disposing) {
    parent.postMessage(event);
  }
  if (disposing && event.type === 'done') {
    process.exit(0);
  }
});

parent.on('message', ({ data }: { data: TransferCommand }) => {
  if (data.type === 'start') {
    started = true;
    receive(data);
    return;
  }
  if (data.type === 'dispose') {
    disposing = true;
    if (!started || finished) {
      process.exit(0);
      return;
    }
    receive({ type: 'stop' });
    return;
  }
  receive(data);
});
