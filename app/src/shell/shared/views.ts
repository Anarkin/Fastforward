import { flag, record, type Infer } from '../../lib/shared/schema';

export const textViewSchema = record({
  wordWrap: flag(),
  showWhitespace: flag(),
  highlightSyntax: flag(),
  highlightOccurrences: flag(),
});

export type TextView = Infer<typeof textViewSchema>;

export const imageViewSchema = record({ realSize: flag() });

export type ImageView = Infer<typeof imageViewSchema>;
