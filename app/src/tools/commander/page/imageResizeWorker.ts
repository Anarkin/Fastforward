import { messageOf } from '../../../lib/shared/errors';
import { maxImageRenderErrorLength } from '../shared/protocol';
import {
  resizeImageJob,
  type FromImageResizeWorker,
  type ToImageResizeWorker,
} from './imageResizeCore';

const post = (message: FromImageResizeWorker, transfer: Transferable[] = []) =>
  postMessage(message, { transfer });

addEventListener('message', ({ data }: MessageEvent<ToImageResizeWorker>) => {
  void resizeImageJob(data)
    .then(
      (result): FromImageResizeWorker => ({
        id: data.id,
        ...result,
        ...(result.error !== undefined && {
          error: result.error.slice(0, maxImageRenderErrorLength),
        }),
      }),
      (error): FromImageResizeWorker => ({
        id: data.id,
        ok: false,
        error: messageOf(error).slice(0, maxImageRenderErrorLength),
      }),
    )
    .then((reply) => {
      if (reply.ok && reply.bytes !== undefined) {
        const buffer = reply.bytes.buffer;
        if (buffer instanceof ArrayBuffer) {
          post(reply, [buffer]);
          return;
        }
      }
      post(reply);
    });
});
