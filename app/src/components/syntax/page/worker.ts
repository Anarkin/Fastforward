import { errorText } from '../../../lib/page/errors';
import { makeHighlighter } from './grammars';
import {
  sendUncaught,
  serveColoring,
  type FromSyntax,
  type ToSyntax,
} from './serving';

function laterWithoutTimerClamping(): (run: () => void) => void {
  const channel = new MessageChannel();
  const queued: (() => void)[] = [];
  channel.port1.addEventListener('message', () => queued.shift()?.());
  channel.port1.start();
  return (run) => {
    queued.push(run);
    channel.port2.postMessage(undefined);
  };
}

const post = (message: FromSyntax) => postMessage(message);
const serve = serveColoring(post, laterWithoutTimerClamping());
addEventListener('message', (event: MessageEvent<ToSyntax>) =>
  serve(event.data),
);
addEventListener('error', sendUncaught(post));
addEventListener('unhandledrejection', (event) =>
  post({ type: 'failed', message: errorText(event.reason) }),
);
void makeHighlighter();
