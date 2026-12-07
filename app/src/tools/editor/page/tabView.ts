import {
  flag,
  oneOf,
  optional,
  record,
  text,
} from '../../../lib/shared/schema';
import { focusSchema, typedSchema } from '../../../lib/page/viewFocus';
import {
  maxViewText,
  searchOptionsSchema,
} from '../../../lib/shared/searchOptions';
import { textEncodings } from '../../../components/encodings/shared/textEncodings';

export const editorViewSchema = record({
  finding: optional(flag()),
  replacing: optional(flag()),
  query: optional(
    record({
      text: text({ max: maxViewText }),
      options: searchOptionsSchema,
    }),
  ),
  replacement: optional(text({ max: maxViewText })),
  focus: optional(focusSchema),
  goingToLine: optional(typedSchema),
  reopening: optional(oneOf(['auto', ...textEncodings])),
  language: optional(text({ max: 256 })),
});
