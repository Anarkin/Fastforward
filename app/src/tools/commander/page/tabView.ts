import {
  count,
  flag,
  keyed,
  list,
  never,
  oneOf,
  optional,
  record,
  text,
  type Infer,
} from '../../../lib/shared/schema';
import { focusSchema, typedSchema } from '../../../lib/page/viewFocus';
import {
  maxViewText,
  searchOptionsSchema,
  searchSchema,
} from '../../../lib/shared/searchOptions';
import { packFormats, packLevels, zipCiphers } from '../shared/packing';
import { searchKinds } from '../shared/search';
import { sides } from '../shared/sides';
import { layouts } from './layouts';

const side = oneOf(sides);

const pathText = text({ max: 4096 });

const names = list(pathText, { max: 10_000, whole: true });

const placed = { side, folder: pathText };

const prompted = { ...placed, typed: optional(typedSchema) };

const formSchema = record({
  format: oneOf(packFormats),
  archive: pathText,
  level: oneOf(packLevels),
  password: never<string>(),
  shown: optional(flag()),
  encryptNames: optional(flag()),
  zipCipher: oneOf(zipCiphers),
  splitting: optional(flag()),
  testing: optional(flag()),
  volume: text({ max: 256 }),
});

const searchFormSchema = record({
  folder: pathText,
  names: searchSchema,
  findContents: flag(),
  contents: searchSchema,
  kind: oneOf(searchKinds),
  subfolders: flag(),
  includeHidden: flag(),
  includeOnline: flag(),
});

const dialogsSchema = record({
  deleting: optional(
    record({
      ...placed,
      names,
      permanently: flag(),
      binOff: optional(oneOf([true])),
      archive: optional(pathText),
    }),
  ),
  transferring: optional(
    record({
      ...placed,
      names,
      target: pathText,
      move: flag(),
      existing: optional(names),
    }),
  ),
  makingFolder: optional(record(prompted)),
  makingFile: optional(record(prompted)),
  goingTo: optional(record(prompted)),
  renaming: optional(record({ ...prompted, name: pathText })),
  copyingAs: optional(
    record({ ...prompted, name: pathText, target: pathText }),
  ),
  markingPattern: optional(
    record({ ...placed, mark: flag(), search: searchSchema }),
  ),
  searching: optional(
    record({
      ...placed,
      archive: optional(pathText),
      form: searchFormSchema,
    }),
  ),
  packing: optional(
    record({ ...placed, names, target: pathText, form: optional(formSchema) }),
  ),
});

const marksSchema = record({
  folder: pathText,
  selected: optional(pathText),
  marked: optional(list(pathText, { max: 10_000 })),
});

const filterSchema = record({
  folder: optional(pathText),
  query: text({ max: maxViewText }),
  options: searchOptionsSchema,
});

export const commanderViewSchema = record({
  active: optional(side),
  share: optional(count({ min: Number.MIN_VALUE, max: 1 - Number.EPSILON })),
  focus: optional(focusSchema),
  layouts: optional(
    record({
      left: optional(oneOf(layouts)),
      right: optional(oneOf(layouts)),
    }),
  ),
  panes: optional(
    record({ left: optional(marksSchema), right: optional(marksSchema) }),
  ),
  filters: optional(
    record({ left: optional(filterSchema), right: optional(filterSchema) }),
  ),
  scrolls: optional(keyed(pathText, count({ min: 0 }), { max: 1000 })),
  dialogs: optional(dialogsSchema),
});

export type SidesView = Infer<typeof commanderViewSchema>;

export type KeptDialogs = Infer<typeof dialogsSchema>;
