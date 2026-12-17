import {
  filtered,
  flag,
  list,
  oneOf,
  record,
  text,
  typed,
  type Decoded,
  type Infer,
} from '../../../lib/shared/schema';

export const diffLayouts = ['inline', 'sideBySide'] as const;

export type DiffLayout = (typeof diffLayouts)[number];

export interface LeftOut {
  readonly path: string;
  readonly lines: number | undefined;
}

const maxTextsAsked = 10_000;

function isPathAsked(value: unknown): value is string {
  return (
    typeof value === 'string' && !value.includes('\0') && !value.includes('\n')
  );
}

export const pathAskedSchema = filtered(text(), isPathAsked);

const textSides = ['old', 'new'] as const;

export const textRequestSchema = record({
  path: pathAskedSchema,
  side: oneOf(textSides),
  blob: text(),
});

export type TextRequest = Infer<typeof textRequestSchema>;

export const textRequestsSchema = list(textRequestSchema, {
  max: maxTextsAsked,
  whole: true,
});

export const diffSettingVariants = [
  typed('setShowEntireFile', { show: flag() }),
  typed('setIgnoreWhitespace', { ignore: flag() }),
  typed('setDiffLayout', { layout: oneOf(diffLayouts) }),
] as const;

export type DiffSettingMessage = Decoded<(typeof diffSettingVariants)[number]>;
