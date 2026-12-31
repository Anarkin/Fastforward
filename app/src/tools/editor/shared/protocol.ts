import type { FileTabSize } from '../../../lib/shared/tabSize';
import type { Sentence } from '../../../lib/shared/sentences';
import {
  textEncodings,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import {
  count,
  flag,
  literal,
  oneOf,
  optional,
  present,
  tagged,
  text,
  typed,
  type Decoded,
} from '../../../lib/shared/schema';
import type { KeptBytes, LineEnding, StrayEnding } from './textMarks';

export const viewVersion = 1;

export const maxKeptState = 16 * 1024 * 1024;

export type EndingSource =
  | {
      readonly kind: 'editorConfig';
      readonly ending?: LineEnding;
      readonly file?: string;
    }
  | {
      readonly kind: 'git';
      readonly ending?: LineEnding;
      readonly by?: 'eol' | 'core.autocrlf' | 'core.eol';
    }
  | {
      readonly kind: 'extension';
      readonly ending?: LineEnding;
      readonly extension: string;
    }
  | { readonly kind: 'settings'; readonly ending: LineEnding };

export type EncodingSource =
  | { readonly kind: 'chosen'; readonly encoding?: TextEncoding }
  | { readonly kind: 'bom'; readonly encoding?: TextEncoding }
  | { readonly kind: 'utf16'; readonly encoding?: TextEncoding }
  | { readonly kind: 'utf8'; readonly encoding?: TextEncoding }
  | { readonly kind: 'codePage'; readonly encoding: TextEncoding }
  | {
      readonly kind: 'editorConfig';
      readonly encoding?: TextEncoding;
      readonly bom?: boolean;
      readonly file?: string;
    }
  | {
      readonly kind: 'settings';
      readonly encoding: TextEncoding;
      readonly bom: boolean;
    };

export interface TextShown {
  readonly text: string;
  readonly version: number;
  readonly generation?: number;
  readonly encoding: TextEncoding;
  readonly bom: boolean;
  readonly ending: LineEnding;
  readonly strayEndings: readonly StrayEnding[];
  readonly keptBytes: readonly KeptBytes[];
  readonly indent?: string;
  readonly indentFile?: string;
  readonly fallbackIndent?: string;
  readonly tabSize?: FileTabSize;
  readonly trimTrailingWhitespace?: true;
  readonly insertFinalNewline?: true;
}

const encodingChoiceSchema = oneOf([...textEncodings, 'auto'] as const);

export const editorToHostDecoder = tagged(
  'type',
  typed('readEdited', { tab: text() }),
  typed('editText', { tab: text(), update: present() }),
  typed('editState', {
    tab: text(),
    version: count({ integer: true }),
    generation: optional(count({ integer: true })),
    state: text({ max: maxKeptState }),
  }),
  typed('saveText', {
    tab: text(),
    overwriteReadOnly: optional(literal(true)),
    overwriteChanged: optional(literal(true)),
  }),
  typed('reloadEdited', { tab: text() }),
  typed('compareVersions', { tab: text() }),
  typed('viewEdited', { tab: text(), at: count({ min: 0, integer: true }) }),
  typed('openHttp', { tab: text(), at: count({ min: 0, integer: true }) }),
  typed('saveIn', {
    tab: text(),
    encoding: encodingChoiceSchema,
    bom: flag(),
  }),
  typed('reopenIn', {
    tab: text(),
    encoding: encodingChoiceSchema,
    discard: optional(literal(true)),
  }),
  typed('editSource', { tab: text(), file: text() }),
);

export type EditorToHost = Decoded<typeof editorToHostDecoder>;

export type EditorToWebview =
  | { readonly type: 'show'; readonly tab: string; readonly file: string }
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string }
  | { readonly type: 'settings'; readonly closeBrackets: boolean }
  | {
      readonly type: 'editing';
      readonly tab: string;
      readonly file: string;
      readonly version?: number;
      readonly generation?: number;
      readonly encoding?: TextEncoding;
      readonly bom?: true;
      readonly onDisk?: {
        readonly encoding: TextEncoding;
        readonly bom: boolean;
      };
      readonly changed?: true;
      readonly readOnly?: true;
      readonly made?: true;
      readonly size?: number;
      readonly error?: Sentence;
      readonly endingSources?: readonly EndingSource[];
      readonly encodingSources?: readonly EncodingSource[];
    }
  | {
      readonly type: 'editedText';
      readonly tab: string;
      readonly shown: TextShown;
      readonly state?: string;
      readonly reloaded?: true;
      readonly at?: number;
    }
  | {
      readonly type: 'textChanged';
      readonly tab: string;
      readonly changed: boolean;
    }
  | {
      readonly type: 'textSaved';
      readonly tab: string;
      readonly version: number;
      readonly generation?: number;
      readonly fromGeneration?: number;
      readonly changes?: unknown;
    }
  | { readonly type: 'askOverwrite'; readonly tab: string }
  | { readonly type: 'askChangedOnDisk'; readonly tab: string }
  | {
      readonly type: 'askReopen';
      readonly tab: string;
      readonly encoding: TextEncoding | 'auto';
    };

export type EditorToWebviewOf<T extends EditorToWebview['type']> = Extract<
  EditorToWebview,
  { readonly type: T }
>;
