import * as path from 'node:path';
import {
  isTextEncoding,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import { reasonOf } from '../../../lib/main/reasons';
import { messageOf } from '../../../lib/shared/errors';
import { strings } from '../../../lib/shared/strings';
import type { Page, ShellAccess } from '../../../shell/main/toolContract';
import {
  maxDraftTextLength,
  maxTotalDraftChars,
  withoutFile,
  type KeyValueRow,
  type RequestDraft,
  type RequestOptions,
} from '../shared/model';
import type {
  HttpSessionView,
  RawEditorState,
  ResponseSummary,
} from '../shared/protocol';
import { parseFirstHttpRequest } from './parser';
import { SendFailure } from './sender';

export type PendingPartFile = {
  readonly file: string;
  readonly fileName: string;
};

export type TabSession<Response extends { readonly summary: ResponseSummary }> =
  {
    draft: RequestDraft;
    sourceFile: string | undefined;
    rawEditor: RawEditorState | undefined;
    inFlight: AbortController | undefined;
    finding: AbortController | undefined;
    findingRequest: number | undefined;
    choosingFile: boolean;
    settingPretty: boolean;
    wantedPretty: boolean | undefined;
    readonly approvedFiles: Set<string>;
    readonly approvedFileValues: Set<string>;
    readonly pendingPartFiles: Map<string, PendingPartFile>;
    error: string | undefined;
    response: Response | undefined;
    revisions: number;
  };

export function createTabSession<
  Response extends { readonly summary: ResponseSummary },
>(draft: RequestDraft, sourceFile?: string): TabSession<Response> {
  const { approvedFiles, approvedFileValues } = seedApprovedFromDraft(draft);
  return {
    draft,
    sourceFile,
    rawEditor: undefined,
    inFlight: undefined,
    finding: undefined,
    findingRequest: undefined,
    choosingFile: false,
    settingPretty: false,
    wantedPretty: undefined,
    approvedFiles,
    approvedFileValues,
    pendingPartFiles: new Map(),
    error: undefined,
    response: undefined,
    revisions: 0,
  };
}

export function sessionViewOf<
  Response extends { readonly summary: ResponseSummary },
>(tab: string, session: TabSession<Response>): HttpSessionView {
  return {
    tab,
    draft: session.draft,
    ...(session.rawEditor !== undefined && { rawEditor: session.rawEditor }),
    sending: session.inFlight !== undefined,
    ...(session.error !== undefined && { error: session.error }),
    ...(session.response !== undefined && {
      response: session.response.summary,
    }),
  };
}

const charsetAliases: Readonly<Record<string, TextEncoding>> = {
  utf8: 'utf-8',
  'us-ascii': 'utf-8',
  ascii: 'utf-8',
  latin1: 'windows-1252',
  'iso-8859-1': 'windows-1252',
  iso88591: 'windows-1252',
  cp1252: 'windows-1252',
  cp1250: 'windows-1250',
  cp1251: 'windows-1251',
  cp1253: 'windows-1253',
  cp1254: 'windows-1254',
  cp1255: 'windows-1255',
  cp1256: 'windows-1256',
  cp1257: 'windows-1257',
  cp1258: 'windows-1258',
  cp874: 'windows-874',
  'tis-620': 'windows-874',
  'iso-8859-11': 'windows-874',
  'utf-16': 'utf-16le',
  cp866: 'ibm866',
  '866': 'ibm866',
  mac: 'macintosh',
  'x-mac-roman': 'macintosh',
  latin2: 'iso-8859-2',
  latin3: 'iso-8859-3',
  latin4: 'iso-8859-4',
  cyrillic: 'iso-8859-5',
  arabic: 'iso-8859-6',
  greek: 'iso-8859-7',
  hebrew: 'iso-8859-8',
  latin6: 'iso-8859-10',
  latin9: 'iso-8859-15',
};

export function isPreviewableImageMime(contentType: string): boolean {
  const mime = (contentType.split(';')[0] ?? '').trim().toLowerCase();
  return (
    mime === 'image/png' ||
    mime === 'image/jpeg' ||
    mime === 'image/gif' ||
    mime === 'image/webp' ||
    mime === 'image/svg+xml' ||
    mime === 'image/bmp' ||
    mime === 'image/avif' ||
    mime === 'image/x-icon' ||
    mime === 'image/vnd.microsoft.icon'
  );
}

export function encodingFromContentType(
  contentType: string,
): TextEncoding | undefined {
  const match = /\bcharset=(?:"([^"]+)"|([^;\s]+))/i.exec(contentType);
  const raw = (match?.[1] ?? match?.[2] ?? '').trim().toLowerCase();
  if (raw === '') {
    return undefined;
  }
  if (isTextEncoding(raw)) {
    return raw;
  }
  return charsetAliases[raw];
}

function sumRowsChars(rows: readonly KeyValueRow[]): number {
  let total = 0;
  for (const row of rows) {
    total += row.id.length + row.name.length + row.value.length;
  }
  return total;
}

export function draftExceedsBudget(draft: RequestDraft): boolean {
  if (draft.rawText.length > maxDraftTextLength) {
    return true;
  }
  let chars =
    draft.title.length +
    draft.url.length +
    draft.rawText.length +
    (draft.baseFolder?.length ?? 0) +
    (draft.body.rawFile?.length ?? 0) +
    sumRowsChars(draft.params) +
    sumRowsChars(draft.headers) +
    sumRowsChars(draft.variables) +
    sumRowsChars(draft.body.urlencoded);
  if (draft.auth.kind === 'bearer') {
    chars += draft.auth.token.length;
  } else if (draft.auth.kind === 'basic') {
    chars += draft.auth.username.length + draft.auth.password.length;
  } else if (draft.auth.kind === 'apiKey') {
    chars += draft.auth.key.length + draft.auth.value.length;
  }
  for (const row of draft.body.multipart) {
    if (row.value.length > maxDraftTextLength) {
      return true;
    }
    chars +=
      row.id.length +
      row.name.length +
      row.value.length +
      row.contentType.length +
      (row.fileName?.length ?? 0);
  }
  return chars > maxTotalDraftChars;
}

export function formatSendFailure(err: unknown, timeoutMs: number): string {
  if (!(err instanceof SendFailure)) {
    return strings.http.errors.failed(messageOf(err));
  }
  switch (err.kind) {
    case 'cancelled':
      return strings.http.errors.cancelled;
    case 'timedOut':
      return strings.http.errors.timedOut(timeoutMs);
    case 'invalidUrl':
      return strings.http.errors.invalidUrl(err.message);
    case 'noFileSelected':
      return strings.http.errors.noFileSelected;
    case 'fileNotAllowed':
      return strings.http.errors.fileNotAllowed;
    case 'notRegularFile':
      return strings.http.errors.notRegularFile;
    case 'fileTooLarge':
      return strings.http.errors.fileTooLarge;
    case 'payloadTooLarge':
      return strings.http.errors.payloadTooLarge;
    case 'connectionClosedEarly':
      return strings.http.errors.connectionClosedEarly;
    case 'tooManyRedirects':
      return strings.http.errors.tooManyRedirects;
    case 'failed':
      return strings.http.errors.failed(err.message);
    default:
      return err.kind satisfies never;
  }
}

export async function loadDraftFromRootFile(
  page: Page,
  rootFile: string,
  blankDraft: RequestDraft,
  readFile: (file: string) => Promise<string>,
  sizeOf: ((file: string) => Promise<number>) | undefined,
  defaultOptions: RequestOptions | undefined,
  shell: ShellAccess,
): Promise<RequestDraft> {
  const baseFolder = path.dirname(rootFile);
  let seeded: RequestDraft = { ...blankDraft, baseFolder };
  try {
    if (sizeOf !== undefined && (await sizeOf(rootFile)) > maxDraftTextLength) {
      shell.notice(page, {
        level: 'error',
        message: strings.http.errors.draftTooLarge,
      });
      return seeded;
    }
    const text = await readFile(rootFile);
    const parsed = parseFirstHttpRequest(text, baseFolder, defaultOptions);
    if (parsed !== undefined) {
      if (draftExceedsBudget(parsed)) {
        shell.notice(page, {
          level: 'error',
          message: strings.http.errors.draftTooLarge,
        });
      } else {
        seeded = parsed;
      }
    }
  } catch (err) {
    shell.notice(page, {
      level: 'error',
      message: strings.textFile.couldNotRead(rootFile, reasonOf(err)),
    });
  }
  return seeded;
}

function seedApprovedFromDraft(draft: RequestDraft): {
  readonly approvedFiles: Set<string>;
  readonly approvedFileValues: Set<string>;
} {
  const approvedFiles = new Set<string>();
  const approvedFileValues = new Set<string>();
  for (const row of draft.body.multipart) {
    if (row.kind === 'file' && row.value !== '') {
      approvedFileValues.add(row.value);
    }
  }
  return { approvedFiles, approvedFileValues };
}

export function sanitizeIncomingDraft(
  current: RequestDraft,
  incoming: RequestDraft,
  approvedFileValues: ReadonlySet<string>,
  pendingPartFiles?: Map<string, PendingPartFile>,
): { readonly draft: RequestDraft; readonly reassertedRows: string[] } {
  const prevMultipart = new Map(
    current.body.multipart.map((row) => [row.id, row]),
  );
  const reassertedRows: string[] = [];
  const sanitizedMultipart = incoming.body.multipart.map((row) => {
    const pending = pendingPartFiles?.get(row.id);
    if (pending !== undefined) {
      if (row.kind !== 'file' || row.value === pending.file) {
        pendingPartFiles?.delete(row.id);
      } else {
        reassertedRows.push(row.id);
        return {
          ...withoutFile(row),
          value: pending.file,
          fileName: pending.fileName,
        };
      }
    }
    if (
      row.kind !== 'file' ||
      row.value === '' ||
      approvedFileValues.has(row.value)
    ) {
      return row;
    }
    const previous = prevMultipart.get(row.id);
    if (
      previous !== undefined &&
      previous.kind === 'file' &&
      (previous.value === '' || approvedFileValues.has(previous.value))
    ) {
      return {
        ...withoutFile(row),
        value: previous.value,
        ...(previous.fileName !== undefined && { fileName: previous.fileName }),
        ...(previous.inferFileName === true && {
          inferFileName: true as const,
        }),
        ...(previous.fileVariables === true && {
          fileVariables: true as const,
        }),
      };
    }
    return { ...withoutFile(row), value: '' };
  });

  const keepRawFile =
    incoming.body.rawFile !== undefined && current.body.rawFile !== undefined;
  const {
    rawFile: _incomingFile,
    rawFileVariables: _incomingVars,
    ...restBody
  } = incoming.body;
  const sanitizedBody = {
    ...restBody,
    multipart: sanitizedMultipart,
    ...(keepRawFile &&
      current.body.rawFile !== undefined && { rawFile: current.body.rawFile }),
    ...(keepRawFile &&
      current.body.rawFileVariables !== undefined && {
        rawFileVariables: current.body.rawFileVariables,
      }),
  };

  const { baseFolder: _incomingBase, ...restDraft } = incoming;
  return {
    draft: {
      ...restDraft,
      ...(current.baseFolder !== undefined && {
        baseFolder: current.baseFolder,
      }),
      body: sanitizedBody,
    },
    reassertedRows,
  };
}
