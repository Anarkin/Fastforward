import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import {
  pagedToHostDecoder,
  type CopiedAs,
  type PagedToHost,
  type PagedToWebview,
} from '../../../components/viewer/shared/protocol';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import {
  decodeRequestDraft,
  maxDraftTextLength,
  type RequestDraft,
} from './model';

export const viewVersion = 1;

export type { CopiedAs };

export type RedirectHop = {
  readonly status: number;
  readonly method: string;
  readonly url: string;
};

export type ResponseHeader = {
  readonly name: string;
  readonly value: string;
};

export type ResponseSummary = {
  readonly id: number;
  readonly status: number;
  readonly statusText: string;
  readonly headers: readonly ResponseHeader[];
  readonly redirects: readonly RedirectHop[];
  readonly durationMs: number;
  readonly sizeBytes: number;
  readonly viewSizeBytes: number;
  readonly binary: boolean;
  readonly detectedEncoding: TextEncoding | undefined;
  readonly contentType: string;
  readonly language: string;
  readonly canPretty: boolean;
  readonly pretty: boolean;
  readonly previewKind: 'image' | undefined;
  readonly truncated: boolean;
};

export type RawEditorState = {
  readonly stateJson?: string;
  readonly scrollTop?: number;
  readonly scrollOffset?: number;
  readonly scrollLeft?: number;
};

export type HttpSessionView = {
  readonly tab: string;
  readonly draft: RequestDraft;
  readonly rawEditor?: RawEditorState;
  readonly sending: boolean;
  readonly error?: string;
  readonly response?: ResponseSummary;
};

export type HttpToHost =
  | PagedToHost
  | {
      readonly type: 'updateDraft';
      readonly tab: string;
      readonly draft: RequestDraft;
      readonly rawEditor?: RawEditorState;
    }
  | {
      readonly type: 'updateRawEditor';
      readonly tab: string;
      readonly rawText: string;
      readonly rawEditor?: RawEditorState;
    }
  | {
      readonly type: 'send';
      readonly tab: string;
    }
  | {
      readonly type: 'cancel';
      readonly tab: string;
    }
  | {
      readonly type: 'setPretty';
      readonly tab: string;
      readonly pretty: boolean;
    }
  | {
      readonly type: 'choosePartFile';
      readonly tab: string;
      readonly rowId: string;
    };

export type HttpToWebview =
  | PagedToWebview
  | {
      readonly type: 'settings';
      readonly closeBrackets: boolean;
    }
  | {
      readonly type: 'show';
      readonly tab: string;
      readonly session: HttpSessionView;
    }
  | {
      readonly type: 'hide';
    }
  | {
      readonly type: 'closed';
      readonly tab: string;
    }
  | {
      readonly type: 'sending';
      readonly tab: string;
      readonly sending: boolean;
      readonly error?: string;
    }
  | {
      readonly type: 'responded';
      readonly tab: string;
      readonly response: ResponseSummary;
      readonly kind?: 'response' | 'pretty';
    }
  | {
      readonly type: 'partFileChosen';
      readonly tab: string;
      readonly rowId: string;
      readonly file: string;
      readonly fileName: string;
    };

export const maxEditorStateJsonChars = 2 * 1024 * 1024;

function decodeRawEditorState(value: unknown): RawEditorState | undefined {
  if (!isRecord(value)) {
    return undefined;
  }
  const scrollTop = ownPropertyOf(value, 'scrollTop');
  const scrollOffset = ownPropertyOf(value, 'scrollOffset');
  const scrollLeft = ownPropertyOf(value, 'scrollLeft');
  if (
    scrollTop !== undefined &&
    (typeof scrollTop !== 'number' ||
      !Number.isFinite(scrollTop) ||
      scrollTop < 0)
  ) {
    return undefined;
  }
  if (
    scrollOffset !== undefined &&
    (typeof scrollOffset !== 'number' ||
      !Number.isFinite(scrollOffset) ||
      scrollOffset < 0)
  ) {
    return undefined;
  }
  if (
    scrollLeft !== undefined &&
    (typeof scrollLeft !== 'number' ||
      !Number.isFinite(scrollLeft) ||
      scrollLeft < 0)
  ) {
    return undefined;
  }
  const stateJson = ownPropertyOf(value, 'stateJson');
  if (
    stateJson !== undefined &&
    (typeof stateJson !== 'string' ||
      stateJson.length > maxEditorStateJsonChars)
  ) {
    return undefined;
  }
  return {
    ...(stateJson !== undefined && { stateJson }),
    ...(scrollTop !== undefined && { scrollTop }),
    ...(scrollOffset !== undefined && { scrollOffset }),
    ...(scrollLeft !== undefined && { scrollLeft }),
  };
}

export function isPagedMessage(value: HttpToHost): value is PagedToHost {
  return (
    value.type === 'copyWhole' ||
    value.type === 'readBytes' ||
    value.type === 'readText' ||
    value.type === 'findText' ||
    value.type === 'stopFind' ||
    value.type === 'readLineStarts' ||
    value.type === 'readRows'
  );
}

export function decodeHttpToHost(raw: unknown): HttpToHost | undefined {
  const paged = pagedToHostDecoder.decode(raw);
  if (paged !== undefined) {
    return paged;
  }
  if (
    !isRecord(raw) ||
    typeof raw.type !== 'string' ||
    typeof raw.tab !== 'string' ||
    raw.tab.length === 0 ||
    raw.tab.length > 256
  ) {
    return undefined;
  }
  switch (raw.type) {
    case 'updateDraft': {
      const draft = decodeRequestDraft(ownPropertyOf(raw, 'draft'));
      if (draft === undefined) {
        return undefined;
      }
      const rawEditorInput = ownPropertyOf(raw, 'rawEditor');
      const rawEditor =
        rawEditorInput === undefined
          ? undefined
          : decodeRawEditorState(rawEditorInput);
      if (rawEditorInput !== undefined && rawEditor === undefined) {
        return undefined;
      }
      return {
        type: 'updateDraft',
        tab: raw.tab,
        draft,
        ...(rawEditor !== undefined && { rawEditor }),
      };
    }
    case 'updateRawEditor': {
      const rawText = ownPropertyOf(raw, 'rawText');
      if (typeof rawText !== 'string' || rawText.length > maxDraftTextLength) {
        return undefined;
      }
      const rawEditorInput = ownPropertyOf(raw, 'rawEditor');
      const rawEditor =
        rawEditorInput === undefined
          ? undefined
          : decodeRawEditorState(rawEditorInput);
      if (rawEditorInput !== undefined && rawEditor === undefined) {
        return undefined;
      }
      return {
        type: 'updateRawEditor',
        tab: raw.tab,
        rawText,
        ...(rawEditor !== undefined && { rawEditor }),
      };
    }
    case 'send':
      return { type: 'send', tab: raw.tab };
    case 'cancel':
      return { type: 'cancel', tab: raw.tab };
    case 'setPretty': {
      const pretty = ownPropertyOf(raw, 'pretty');
      return typeof pretty === 'boolean'
        ? { type: 'setPretty', tab: raw.tab, pretty }
        : undefined;
    }
    case 'choosePartFile': {
      const rowId = ownPropertyOf(raw, 'rowId');
      return typeof rowId === 'string' &&
        rowId.length > 0 &&
        rowId.length <= 256
        ? { type: 'choosePartFile', tab: raw.tab, rowId }
        : undefined;
    }
    default:
      return undefined;
  }
}
