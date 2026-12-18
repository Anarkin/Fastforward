import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  list,
  oneOf,
  optional,
  tagged,
  text,
  typed,
  type Decoded,
} from '../../../lib/shared/schema';
import {
  diffSettingVariants,
  textRequestSchema,
  type TextRequest,
} from '../../../components/diff/shared/protocol';
import type { DiffSettings } from '../../../components/diff/shared/settings';
import type { ListedVersions } from '../../../components/versions/shared/versions';

export const viewVersion = 1;

const comparedSides = ['old', 'new'] as const;

export type ComparedSide = (typeof comparedSides)[number];

export interface CompareView {
  readonly oldVersion?: string;
  readonly newVersion?: string;
  readonly tab: string;
  readonly name: string;
  readonly old: string;
  readonly new: string;
  readonly patch: string;
  readonly entire: boolean;
  readonly version: number;
  readonly same?: 'identical' | 'encoding' | 'whitespace';
  readonly encodings?: {
    readonly old?: TextEncoding;
    readonly new?: TextEncoding;
  };
  readonly withBom?: readonly ComparedSide[];
  readonly tabSize?: number;
  readonly sizes?: { readonly old: number; readonly new: number };
  readonly error?: Sentence;
}

export type ComparedText = TextRequest & { readonly text: string | undefined };

const diffTextRequestsSchema = list(textRequestSchema, {
  max: 16,
  whole: true,
});

export const diffToHostDecoder = tagged(
  'type',
  typed('loadTexts', { tab: text(), requests: diffTextRequestsSchema }),
  typed('refresh', { tab: text() }),
  typed('chooseVersion', {
    tab: text(),
    side: oneOf(comparedSides),
    rev: optional(text()),
  }),
  ...diffSettingVariants,
);

export type DiffToHost = Decoded<typeof diffToHostDecoder>;

export type DiffToWebview =
  | {
      readonly type: 'show';
      readonly tab: string;
      readonly settings: DiffSettings;
    }
  | { readonly type: 'settings'; readonly settings: DiffSettings }
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string }
  | { readonly type: 'compare'; readonly compare: CompareView }
  | {
      readonly type: 'texts';
      readonly tab: string;
      readonly texts: readonly ComparedText[];
    }
  | ({
      readonly type: 'versions';
      readonly tab: string;
      readonly side: ComparedSide;
    } & ListedVersions);
