import { messageOf } from '../../../lib/shared/errors';
import type { Box, Size } from '../../../lib/shared/geometry';
import { strings } from '../../../lib/shared/strings';
import { evenVideoCropFromViewport } from '../shared/geometry';
import type {
  OverlayInit,
  OverlayToHost,
  VideoExtension,
} from '../shared/protocol';

const targetFps = 30;
const chunkTimesliceMs = 250;
const targetVideoBitsPerSecond = 8_000_000;

const mimeCandidates: readonly {
  readonly mimeType: string;
  readonly extension: VideoExtension;
}[] = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
  { mimeType: 'video/mp4', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
];

export function selectRecorderFormat(
  isSupported: (mimeType: string) => boolean = (mimeType) =>
    typeof MediaRecorder !== 'undefined' &&
    MediaRecorder.isTypeSupported(mimeType),
):
  | { readonly mimeType: string; readonly extension: VideoExtension }
  | undefined {
  return mimeCandidates.find((candidate) => isSupported(candidate.mimeType));
}

export interface VideoRecorderSession {
  stop(): void;
  cancel?(): void;
}

export interface RecorderSlot {
  start(
    launch: (signal: AbortSignal) => Promise<VideoRecorderSession | undefined>,
  ): void;
  stop(): void;
  cancel(): void;
}

export function createRecorderSlot(): RecorderSlot {
  let runId = 0;
  let active: VideoRecorderSession | undefined;
  let controller: AbortController | undefined;
  let stopPending = false;
  return {
    start: (launch) => {
      controller?.abort();
      controller = new AbortController();
      if (active !== undefined) {
        if (active.cancel !== undefined) {
          active.cancel();
        } else {
          active.stop();
        }
        active = undefined;
      }
      stopPending = false;
      const id = ++runId;
      const { signal } = controller;
      void launch(signal).then((session) => {
        if (session === undefined) {
          return;
        }
        if (id !== runId || signal.aborted) {
          if (session.cancel !== undefined) {
            session.cancel();
          } else {
            session.stop();
          }
          return;
        }
        active = session;
        if (stopPending) {
          stopPending = false;
          active = undefined;
          session.stop();
        }
      });
    },
    stop: () => {
      if (active !== undefined) {
        const current = active;
        active = undefined;
        current.stop();
      } else {
        stopPending = true;
      }
    },
    cancel: () => {
      runId += 1;
      stopPending = false;
      controller?.abort();
      controller = undefined;
      const current = active;
      active = undefined;
      if (current !== undefined) {
        if (current.cancel !== undefined) {
          current.cancel();
        } else {
          current.stop();
        }
      }
    },
  };
}

export async function startDesktopRecording(
  init: OverlayInit,
  rect: Box,
  viewport: Size,
  post: (message: OverlayToHost) => void,
  signal?: AbortSignal,
): Promise<VideoRecorderSession | undefined> {
  const isAborted = (): boolean => signal?.aborted === true;
  if (isAborted()) {
    return undefined;
  }
  const chosen = selectRecorderFormat();
  if (chosen === undefined) {
    post({
      type: 'videoFailed',
      reason: strings.capture.noVideoEncoder,
    });
    return undefined;
  }

  let rawStream: MediaStream | undefined;
  let canvasStream: MediaStream | undefined;
  let drawTimer: ReturnType<typeof setInterval> | undefined;
  let videoElement: HTMLVideoElement | undefined;
  let pendingChunks = Promise.resolve();
  let stopped = false;
  let cancelled = false;

  const cleanupMedia = (): void => {
    if (drawTimer !== undefined) {
      clearInterval(drawTimer);
      drawTimer = undefined;
    }
    if (videoElement !== undefined) {
      videoElement.pause();
      videoElement.srcObject = null;
      videoElement = undefined;
    }
    for (const track of canvasStream?.getTracks() ?? []) {
      track.stop();
    }
    for (const track of rawStream?.getTracks() ?? []) {
      track.stop();
    }
  };

  try {
    rawStream = await navigator.mediaDevices.getDisplayMedia({
      video: {
        frameRate: { ideal: targetFps, max: targetFps },
      },
      audio: false,
    });
    if (isAborted()) {
      cleanupMedia();
      return undefined;
    }

    const video = document.createElement('video');
    video.muted = true;
    video.playsInline = true;
    video.srcObject = rawStream;
    videoElement = video;
    await video.play();
    if (isAborted()) {
      cleanupMedia();
      return undefined;
    }

    const sourceWidth = video.videoWidth || init.physicalWidth;
    const sourceHeight = video.videoHeight || init.physicalHeight;
    const crop = evenVideoCropFromViewport(
      rect,
      viewport,
      {
        width: sourceWidth,
        height: sourceHeight,
      },
      init.clientScreen,
      init.monitorScreen,
    );

    const canvas = document.createElement('canvas');
    canvas.width = crop.width;
    canvas.height = crop.height;
    const context = canvas.getContext('2d');
    if (context === null) {
      cleanupMedia();
      post({
        type: 'videoFailed',
        reason: strings.capture.noVideoCanvas,
      });
      return undefined;
    }

    const drawFrame = (): void => {
      if (video.readyState >= HTMLMediaElement.HAVE_CURRENT_DATA) {
        context.drawImage(
          video,
          crop.x,
          crop.y,
          crop.width,
          crop.height,
          0,
          0,
          crop.width,
          crop.height,
        );
      }
    };

    drawFrame();
    drawTimer = setInterval(drawFrame, Math.round(1000 / targetFps));
    canvasStream = canvas.captureStream(targetFps);

    const recorder = new MediaRecorder(canvasStream, {
      mimeType: chosen.mimeType,
      videoBitsPerSecond: targetVideoBitsPerSecond,
    });

    recorder.addEventListener('dataavailable', (event: BlobEvent) => {
      if (cancelled || event.data.size === 0) {
        return;
      }
      pendingChunks = pendingChunks.then(async () => {
        if (cancelled) {
          return;
        }
        const buffer = await event.data.arrayBuffer();
        if (!cancelled && buffer.byteLength > 0) {
          post({ type: 'videoChunk', bytes: new Uint8Array(buffer) });
        }
      });
    });

    recorder.addEventListener('error', () => {
      if (stopped) {
        return;
      }
      stopped = true;
      cleanupMedia();
      if (!cancelled) {
        post({
          type: 'videoFailed',
          reason: strings.capture.videoEncodingFailed,
        });
      }
    });

    recorder.addEventListener('stop', () => {
      cleanupMedia();
      if (cancelled) {
        return;
      }
      void pendingChunks.then(() => {
        if (!cancelled) {
          post({ type: 'videoDone', extension: chosen.extension });
        }
      });
    });

    const stopRecording = () => {
      if (stopped) {
        return;
      }
      stopped = true;
      if (recorder.state !== 'inactive') {
        try {
          drawFrame();
          recorder.stop();
        } catch (error) {
          cleanupMedia();
          if (!cancelled) {
            post({ type: 'videoFailed', reason: messageOf(error) });
          }
        }
      } else {
        cleanupMedia();
        void pendingChunks.then(() => {
          if (!cancelled) {
            post({ type: 'videoDone', extension: chosen.extension });
          }
        });
      }
    };

    for (const track of rawStream.getVideoTracks()) {
      track.addEventListener('ended', stopRecording, { once: true });
    }

    recorder.start(chunkTimesliceMs);

    return {
      stop: stopRecording,
      cancel: () => {
        if (stopped) {
          return;
        }
        stopped = true;
        cancelled = true;
        if (recorder.state !== 'inactive') {
          try {
            recorder.stop();
          } catch {}
        }
        cleanupMedia();
      },
    };
  } catch (error) {
    stopped = true;
    cleanupMedia();
    if (!cancelled && !isAborted()) {
      post({ type: 'videoFailed', reason: messageOf(error) });
    }
    return undefined;
  }
}
