import type { KeptFocus, KeptTyped } from '../../../lib/page/viewFocus';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { plainSearch } from '../../../lib/shared/searchOptions';
import type { FindQuery } from '../../../components/editing/page/find';

export type EditorAsk = 'overwrite' | 'changed';

export interface KeptEditing {
  readonly finding: boolean;
  readonly replacing: boolean;
  readonly query: FindQuery;
  readonly replacement: string;
  readonly focus: KeptFocus | undefined;
  readonly goingToLine?: KeptTyped | undefined;
  readonly reopening?: TextEncoding | 'auto' | undefined;
}

export const noKeptEditing: KeptEditing = {
  finding: false,
  replacing: false,
  query: { text: '', options: plainSearch },
  replacement: '',
  focus: undefined,
};
