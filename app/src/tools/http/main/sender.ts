import type { RedirectHop, ResponseHeader } from '../shared/protocol';
import type { ResolvedRequest } from './variables';

export type UploadPolicy = {
  readonly approvedFiles: ReadonlySet<string>;
  readonly baseFolder?: string;
};

export type SendInput = {
  readonly request: ResolvedRequest;
  readonly signal: AbortSignal;
  readonly interpolateFile?: (text: string) => string;
  readonly uploadPolicy?: UploadPolicy;
};

export type SentResponse = {
  readonly status: number;
  readonly statusText: string;
  readonly headers: readonly ResponseHeader[];
  readonly redirects: readonly RedirectHop[];
  readonly durationMs: number;
  readonly body: Buffer;
  readonly truncated: boolean;
};

export type SendFailureKind =
  | 'cancelled'
  | 'timedOut'
  | 'invalidUrl'
  | 'noFileSelected'
  | 'fileNotAllowed'
  | 'notRegularFile'
  | 'fileTooLarge'
  | 'payloadTooLarge'
  | 'connectionClosedEarly'
  | 'tooManyRedirects'
  | 'failed';

export class SendFailure extends Error {
  constructor(
    readonly kind: SendFailureKind,
    message: string,
  ) {
    super(message);
  }
}

export type HttpSender = (input: SendInput) => Promise<SentResponse>;
