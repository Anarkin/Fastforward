import type { Notice, Page } from '../../../shell/main/toolContract';
import type {
  EditorToHost,
  EditorToWebview,
  EndingSource,
} from '../shared/protocol';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import type { RecoveryCopies } from '../../../lib/main/recoveryCopies';
import type { Saved } from '../../../lib/main/fileSaving';
import type { TextDefaults } from './textDefaults';

export interface EditingAccess {
  readonly readFile: (file: string) => Promise<Buffer>;
  readonly readStart: (file: string) => Promise<Buffer>;
  readonly statFile: (file: string) => Promise<
    | {
        readonly folder: boolean;
        readonly isFile: boolean;
        readonly size: number;
      }
    | undefined
  >;
  readonly stampOf: (file: string) => Promise<string | undefined>;
  readonly watch: (file: string, onChange: () => void) => () => void;
  readonly saveFile: (
    file: string,
    bytes: Uint8Array,
    overwriteReadOnly: boolean,
  ) => Promise<Saved>;
  readonly codePage: () => Promise<TextEncoding>;
  readonly readOnly: (file: string) => boolean;
  readonly textDefaults?: (
    file: string,
    asksGit: boolean,
  ) => Promise<TextDefaults>;
  readonly endingSources?: (file: string) => Promise<readonly EndingSource[]>;
  readonly recovery?: RecoveryCopies;
}

export interface Overwriting {
  readonly readOnly?: boolean;
  readonly changed?: boolean;
}

export interface ViewedStart {
  readonly byte: number;
  readonly encoding?: TextEncoding;
}

export type EditingMessage = Extract<
  EditorToHost,
  {
    readonly type:
      | 'readEdited'
      | 'editText'
      | 'editState'
      | 'saveText'
      | 'reloadEdited'
      | 'saveIn'
      | 'reopenIn'
      | 'editSource';
  }
>;

export interface EditingShell {
  post(page: Page, message: EditorToWebview): void;
  notice(page: Page, notice: Notice): void;
  namesChanged(page: Page): void;
  pagesShowing(tab: string): readonly Page[];
  shows(page: Page, tab: string): boolean;
  holds(page: Page, tab: string): boolean;
  pagesHolding(tab: string): readonly Page[];
  releasing?(page: Page, tab: string): boolean;
  openEdit(page: Page, file: string): Promise<void>;
}
