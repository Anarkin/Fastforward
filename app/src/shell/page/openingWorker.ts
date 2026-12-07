import type { FromOpeningWorker, ToOpeningWorker } from './openingMessages';
import { OpeningFrames } from './openingFrames';

const post = (message: FromOpeningWorker) => postMessage(message);

const frames = new OpeningFrames({
  now: () => performance.timeOrigin + performance.now(),
  frame: (run) => requestAnimationFrame(run),
  outline: (path) => new Path2D(path),
  post,
});

addEventListener('message', ({ data }: MessageEvent<ToOpeningWorker>) =>
  frames.receive(data),
);
