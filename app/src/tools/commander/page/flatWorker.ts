import type { FromFlatWorker, ToFlatWorker } from './flatMessages';
import { FlatSorter } from './flatSorter';

const post = (answer: FromFlatWorker, transfer: Transferable[]) =>
  postMessage(answer, { transfer });

const sorter = new FlatSorter(post, (run) => setTimeout(run, 0));

addEventListener('message', ({ data }: MessageEvent<ToFlatWorker>) =>
  sorter.receive(data),
);
