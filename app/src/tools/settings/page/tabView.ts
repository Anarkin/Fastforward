import { isSentence } from '../../../lib/page/tips';
import { focusSchema, type KeptFocus } from '../../../lib/page/viewFocus';
import {
  count,
  dictionary,
  flag,
  json,
  list,
  optional,
  record,
  text,
  type Json,
  type Schema,
} from '../../../lib/shared/schema';
import {
  plainSearch,
  searchOptionsSchema,
  type SearchOptions,
} from '../../../lib/shared/searchOptions';
import type { Sentence } from '../../../lib/shared/sentences';

export interface Typed {
  readonly field: string;
  readonly text: string;
  readonly from: Json;
}

export interface Draft {
  readonly value: Json;
  readonly from: Json;
  readonly refused?: readonly Sentence[];
}

export interface SettingsView {
  readonly query: string;
  readonly options: SearchOptions;
  readonly changedOnly: boolean;
  readonly expanded: readonly string[];
  readonly drafts: Readonly<Record<string, Draft>>;
  readonly typed?: Typed | undefined;
  readonly scroll?: number | undefined;
  readonly focus?: KeptFocus | undefined;
}

export const blankView: SettingsView = {
  query: '',
  options: plainSearch,
  changedOnly: false,
  expanded: [],
  drafts: {},
};

const sentenceSchema: Schema<Sentence> = {
  decode: (value) =>
    typeof value === 'string' || isSentence(value) ? value : undefined,
  encode: (value) => json().decode(value),
};

const draftSchema: Schema<Draft> = record({
  value: json(),
  from: json(),
  refused: optional(list(sentenceSchema)),
});

export const settingsViewSchema = record({
  query: optional(text()),
  options: optional(searchOptionsSchema),
  changedOnly: optional(flag()),
  expanded: optional(list(text({ max: 256 }), { max: 200 })),
  drafts: optional(dictionary(draftSchema)),
  typed: optional(
    record({ field: text({ max: 256 }), text: text(), from: json() }),
  ),
  scroll: optional(count({ min: 0 })),
  focus: optional(focusSchema),
});
