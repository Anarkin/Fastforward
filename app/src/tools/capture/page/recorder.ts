import { messageOf } from '../../../lib/shared/errors';
import type { Box, Size } from '../../../lib/shared/geometry';
import { strings } from '../../../lib/shared/strings';
import { evenVideoCropFromViewport } from '../shared/geometry';
import {
  maxVideoChunkBytes,
  type OverlayInit,
  type OverlayToHost,
  type VideoExtension,
} from '../shared/protocol';

const targetFps = 30;
const chunkTimesliceMs = 250;
const targetVideoBitsPerSecond = 8_000_000;

const mimeCandidates: readonly RecorderFormat[] = [
  { mimeType: 'video/mp4;codecs=avc1.42E01E', extension: 'mp4' },
  { mimeType: 'video/mp4;codecs=avc1', extension: 'mp4' },
  { mimeType: 'video/mp4', extension: 'mp4' },
  { mimeType: 'video/webm;codecs=vp9', extension: 'webm' },
  { mimeType: 'video/webm', extension: 'webm' },
];

export interface RecorderFormat {
  readonly mimeType: string;
  readonly extension: VideoExtension;
}

export function recorderFormats(
  isSupported: (mimeType: string) => boolean = (mimeType) =>
    typeof MediaRecorder !== 'undefined' &&
    MediaRecorder.isTypeSupported(mimeType),
): readonly RecorderFormat[] {
  return mimeCandidates.filter((candidate) => isSupported(candidate.mimeType));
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

export function recordedIn(
  formats: readonly RecorderFormat[],
  recorderOf: (format: RecorderFormat) => MediaRecorder,
  {
    post,
    beforeStop,
    ended,
    maxChunkBytes = maxVideoChunkBytes,
  }: {
    readonly post: (message: OverlayToHost) => void;
    readonly beforeStop: () => void;
    readonly ended: () => void;
    readonly maxChunkBytes?: number;
  },
): Required<VideoRecorderSession> {
  let current: MediaRecorder | undefined;
  let pendingChunks = Promise.resolve();
  let stopped = false;
  let cancelled = false;
  let received = false;
  let failed = false;
  let chunkFailed = false;
  let endedOnce = false;

  const finishOnce = (): void => {
    if (endedOnce) {
      return;
    }
    endedOnce = true;
    ended();
  };

  const fail = (reason: string): void => {
    if (failed) {
      return;
    }
    failed = true;
    stopped = true;
    const recorder = current;
    current = undefined;
    try {
      recorder?.stop();
    } catch {}
    finishOnce();
    void pendingChunks.then(() => {
      if (!cancelled) {
        post({ type: 'videoFailed', reason });
      }
    });
  };

  const start = (at: number): void => {
    const format = formats[at];
    if (format === undefined) {
      fail(strings.capture.videoEncodingFailed);
      return;
    }
    let recorder: MediaRecorder;
    try {
      recorder = recorderOf(format);
    } catch {
      start(at + 1);
      return;
    }
    current = recorder;
    recorder.addEventListener('dataavailable', (event: BlobEvent) => {
      if (
        cancelled ||
        failed ||
        current !== recorder ||
        event.data.size === 0
      ) {
        return;
      }
      received = true;
      pendingChunks = pendingChunks.then(async () => {
        if (cancelled || chunkFailed) {
          return;
        }
        try {
          const buffer = await event.data.arrayBuffer();
          if (cancelled || chunkFailed || buffer.byteLength === 0) {
            return;
          }
          const bytes = new Uint8Array(buffer);
          for (
            let offset = 0;
            offset < bytes.byteLength;
            offset += maxChunkBytes
          ) {
            const end = Math.min(offset + maxChunkBytes, bytes.byteLength);
            const slice =
              offset === 0 && end === bytes.byteLength
                ? bytes
                : bytes.slice(offset, end);
            post({ type: 'videoChunk', bytes: slice });
          }
        } catch (error) {
          if (cancelled) {
            return;
          }
          chunkFailed = true;
          fail(messageOf(error));
        }
      });
    });
    recorder.addEventListener('error', () => {
      if (current !== recorder) {
        return;
      }
      if (received || stopped) {
        fail(strings.capture.videoEncodingFailed);
      } else {
        start(at + 1);
      }
    });
    recorder.addEventListener('stop', () => {
      if (current !== recorder) {
        return;
      }
      stopped = true;
      current = undefined;
      finishOnce();
      void pendingChunks.then(() => {
        if (!cancelled && !failed && !chunkFailed) {
          post({ type: 'videoDone', extension: format.extension });
        }
      });
    });
    try {
      recorder.start(chunkTimesliceMs);
    } catch {
      start(at + 1);
    }
  };

  start(0);

  return {
    stop: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      try {
        beforeStop();
        current?.stop();
      } catch (error) {
        fail(messageOf(error));
      }
    },
    cancel: () => {
      if (stopped) {
        return;
      }
      stopped = true;
      cancelled = true;
      const recorder = current;
      current = undefined;
      try {
        recorder?.stop();
      } catch {}
      finishOnce();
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
  const formats = recorderFormats();
  if (formats.length === 0) {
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
    if (video.videoWidth === 0 || video.videoHeight === 0) {
      await new Promise<void>((resolve) => {
        if (isAborted() || (video.videoWidth > 0 && video.videoHeight > 0)) {
          resolve();
          return;
        }
        const done = () => {
          clearTimeout(timer);
          video.removeEventListener('loadedmetadata', done);
          resolve();
        };
        const timer = setTimeout(done, 1000);
        video.addEventListener('loadedmetadata', done, { once: true });
      });
    }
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
    const recorded = canvas.captureStream(targetFps);
    canvasStream = recorded;

    const recording = recordedIn(
      formats,
      ({ mimeType }) =>
        new MediaRecorder(recorded, {
          mimeType,
          videoBitsPerSecond: targetVideoBitsPerSecond,
        }),
      { post, beforeStop: drawFrame, ended: cleanupMedia },
    );

    for (const track of rawStream.getVideoTracks()) {
      track.addEventListener('ended', () => recording.stop(), { once: true });
    }

    return recording;
  } catch (error) {
    cleanupMedia();
    if (!isAborted()) {
      post({ type: 'videoFailed', reason: messageOf(error) });
    }
    return undefined;
  }
}
