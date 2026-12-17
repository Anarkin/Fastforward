import {
  count,
  flag,
  keyed,
  list,
  oneOf,
  optional,
  record,
  text,
  type Infer,
} from '../../../lib/shared/schema';
import { maxViewText, searchSchema } from '../../../lib/shared/searchOptions';
import { focusSchema } from '../../../lib/page/viewFocus';
import { diffPlaceSchema } from '../../../components/diff/page/place';
import { diffViewFields } from '../../../components/diff/page/slice';
import { columnOrder } from './activeColumn';
import { mostWorktrees } from './tabWorktrees';
import { maxCommitMessage } from '../shared/protocol';

export const mostPlaces = 20;

export const mostNamed = 1000;

const keyText = text({ max: 4096 });

const names = list(keyText, { max: mostNamed, whole: true });

export const worktreeViewSchema = record({
  commitsHidden: optional(oneOf([true])),
  column: optional(oneOf(columnOrder)),
  filter: optional(searchSchema),
  commitFilter: optional(searchSchema),
  folders: optional(
    record({ view: optional(keyText), open: names, closed: names }),
  ),
  folds: optional(
    record({
      view: keyText,
      searched: text({ max: maxViewText }),
      closed: names,
    }),
  ),
  cursor: optional(
    record({ key: keyText, from: optional(keyText), view: keyText }),
  ),
  pin: optional(record({ hash: text({ max: 256 }), byKey: flag() })),
  filesScrolls: optional(keyed(keyText, count(), { max: mostPlaces })),
  find: diffViewFields.find,
  focus: optional(focusSchema),
  places: optional(keyed(keyText, diffPlaceSchema, { max: mostPlaces })),
  language: optional(record({ key: keyText, language: text({ max: 256 }) })),
  commitDraft: optional(
    record({
      text: text({ max: maxCommitMessage }),
      savedDraft: optional(text({ max: maxCommitMessage })),
      amend: flag(),
      amends: optional(text({ max: 64 })),
      noVerify: flag(),
      userEdited: flag(),
    }),
  ),
});

export type WorktreeView = Infer<typeof worktreeViewSchema>;

export const gitViewSchema = record({
  worktrees: keyed(keyText, worktreeViewSchema, { max: mostWorktrees }),
});
