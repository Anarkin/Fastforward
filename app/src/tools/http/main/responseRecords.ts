import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  answerBufferRead,
  findInBuffer,
  inspectBuffer,
} from '../../../components/viewer/main/pagedReader';
import { wholeCopyBytes } from '../../../components/viewer/main/wholeCopies';
import type {
  PagedToHost,
  PagedToWebview,
} from '../../../components/viewer/shared/protocol';
import { inThread, type PatternSearch } from '../../../lib/main/patternSearch';
import { maxImageSize } from '../../../lib/shared/images';
import { strings } from '../../../lib/shared/strings';
import type { Page, ShellAccess, Tab } from '../../../shell/main/toolContract';
import { languageForContentType } from '../shared/model';
import { responsePreviewOf } from '../shared/responses';
import type { SentResponse } from './sender';
import { isPreviewableImageMime } from './sessionDrafts';
import type { ResponseSummary } from '../shared/protocol';

export type StoredResponse = {
  readonly summary: ResponseSummary;
  readonly rawBytes: Buffer;
  readonly prettyBytes: Buffer | undefined;
};

function activeResponseBytes(
  resp: StoredResponse | undefined,
): Buffer | undefined {
  if (resp === undefined) {
    return undefined;
  }
  return resp.summary.pretty && resp.prettyBytes !== undefined
    ? resp.prettyBytes
    : resp.rawBytes;
}

function isExplicitUtf16(encoding: TextEncoding | undefined): boolean {
  return encoding === 'utf-16le' || encoding === 'utf-16be';
}

export function buildStoredResponse(
  revision: number,
  sent: SentResponse,
  contentType: string,
  explicitCharset: TextEncoding | undefined,
  prettyBytes: Buffer | undefined,
  fallback: TextEncoding | undefined,
): StoredResponse {
  const canPretty = prettyBytes !== undefined;
  const pretty = canPretty;
  const viewedBytes =
    pretty && prettyBytes !== undefined ? prettyBytes : sent.body;
  const inspected = inspectBuffer(viewedBytes, fallback);
  const utf16Raw =
    !(pretty && prettyBytes !== undefined) && isExplicitUtf16(explicitCharset);
  const binary = utf16Raw ? false : inspected.binary;
  const detectedEncoding =
    pretty && prettyBytes !== undefined
      ? undefined
      : (inspected.detected ?? (binary ? undefined : explicitCharset));
  const sampleText = binary
    ? ''
    : viewedBytes.subarray(0, 4096).toString('utf8');
  const language = languageForContentType(contentType, sampleText);
  const previewKind =
    isPreviewableImageMime(contentType) &&
    sent.body.length > 0 &&
    sent.body.length <= maxImageSize
      ? 'image'
      : undefined;

  return {
    summary: {
      id: revision,
      status: sent.status,
      statusText: sent.statusText,
      headers: sent.headers,
      redirects: sent.redirects,
      durationMs: sent.durationMs,
      sizeBytes: sent.body.length,
      viewSizeBytes: inspected.size,
      binary,
      detectedEncoding,
      contentType,
      language,
      canPretty,
      pretty,
      previewKind,
      truncated: sent.truncated,
    },
    rawBytes: sent.body,
    prettyBytes,
  };
}

export function rebuildPrettyResponse(
  current: StoredResponse,
  revision: number,
  targetPretty: boolean,
  explicitCharset: TextEncoding | undefined,
  fallback: TextEncoding | undefined,
): StoredResponse {
  const activeBytes =
    targetPretty && current.prettyBytes !== undefined
      ? current.prettyBytes
      : current.rawBytes;
  const inspected = inspectBuffer(activeBytes, fallback);
  const utf16Raw =
    !(targetPretty && current.prettyBytes !== undefined) &&
    isExplicitUtf16(explicitCharset);
  const binary = utf16Raw ? false : inspected.binary;
  const detectedEncoding =
    targetPretty && current.prettyBytes !== undefined
      ? undefined
      : (inspected.detected ?? (binary ? undefined : explicitCharset));
  return {
    ...current,
    summary: {
      ...current.summary,
      id: revision,
      pretty: targetPretty,
      viewSizeBytes: inspected.size,
      binary,
      detectedEncoding,
    },
  };
}

export function serveStoredPreview(
  url: URL,
  tabs: readonly Tab[],
  responseOf: (tabId: string) => StoredResponse | undefined,
): Response {
  const asked = responsePreviewOf(url);
  if (asked === undefined) {
    return new Response(null, { status: 404 });
  }
  const openTab = tabs.find(
    (tab) => tab.id === asked.tab && tab.tool === 'http',
  );
  const resp = openTab === undefined ? undefined : responseOf(asked.tab);
  if (
    resp === undefined ||
    resp.summary.id !== asked.revision ||
    resp.summary.previewKind !== 'image' ||
    resp.rawBytes.length === 0 ||
    resp.rawBytes.length > maxImageSize
  ) {
    return new Response(null, { status: 404 });
  }
  const mime =
    (resp.summary.contentType.split(';')[0] ?? '').trim() ||
    'application/octet-stream';
  return new Response(new Uint8Array(resp.rawBytes), {
    headers: {
      'content-type': mime,
      'cache-control': 'no-store',
    },
  });
}

export type PagedSessionTarget = {
  response: StoredResponse | undefined;
  finding: AbortController | undefined;
  findingRequest: number | undefined;
};

export async function handlePagedResponseMessage(
  page: Page,
  message: PagedToHost,
  session: PagedSessionTarget,
  patterns: PatternSearch | undefined,
  copy: (text: string) => void,
  shell: ShellAccess,
  isStillShown: () => boolean,
  post: (reply: PagedToWebview) => void,
): Promise<void> {
  const tabId = message.tab;
  const useRawBytes =
    message.type === 'readBytes' ||
    (message.type === 'copyWhole' && message.as === 'hex') ||
    (message.type === 'findText' && message.raw === true);
  const bytes = useRawBytes
    ? session.response?.rawBytes
    : activeResponseBytes(session.response);
  if (bytes === undefined) {
    return;
  }

  if (message.type === 'copyWhole') {
    const copied = wholeCopyBytes(bytes, message.as, message.encoding);
    if (copied.kind === 'copied') {
      copy(copied.text);
      return;
    }
    shell.notice(page, {
      level: 'error',
      message: strings.viewer.tooLargeToCopy(
        copied.megabytes,
        copied.most,
        copied.as,
      ),
    });
    return;
  }
  if (message.type === 'stopFind') {
    if (session.findingRequest === message.request) {
      session.finding?.abort();
      session.finding = undefined;
      session.findingRequest = undefined;
    }
    return;
  }
  if (message.type === 'findText') {
    session.finding?.abort();
    const controller = new AbortController();
    session.finding = controller;
    session.findingRequest = message.request;
    await findInBuffer(
      tabId,
      bytes,
      message,
      controller.signal,
      patterns ?? inThread,
      (reply) => {
        if (isStillShown()) {
          post(reply);
        }
      },
      () =>
        shell.notice(page, {
          level: 'error',
          message: strings.find.tooSlow,
        }),
    );
    if (session.finding === controller) {
      session.finding = undefined;
      session.findingRequest = undefined;
    }
    return;
  }

  const reply = await answerBufferRead(tabId, bytes, message);
  if (reply !== undefined && isStillShown()) {
    post(reply);
  }
}
