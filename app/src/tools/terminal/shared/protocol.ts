import {
  count,
  maybe,
  record,
  tagged,
  text,
  typed,
  type Decoded,
  type Infer,
} from '../../../lib/shared/schema';

export const viewVersion = 1;

export const maxInputLength = 65_536;

const maxAckChars = 1_000_000;

export interface WindowsPty {
  readonly backend: 'conpty';
  readonly buildNumber: number;
}

const lineSchema = count({ min: 0, integer: true });
const positiveInt = count({ min: 1, integer: true });

const cellPositionSchema = record({ x: lineSchema, y: lineSchema });

const cellRangeSchema = record({
  start: cellPositionSchema,
  end: cellPositionSchema,
});

export type CellRange = Infer<typeof cellRangeSchema>;

export const terminalToHostDecoder = tagged(
  'type',
  typed('open', { tab: text(), columns: positiveInt, rows: positiveInt }),
  typed('input', { tab: text(), data: text({ max: maxInputLength }) }),
  typed('inputBytes', { tab: text(), data: text({ max: maxInputLength }) }),
  typed('resize', { tab: text(), columns: positiveInt, rows: positiveInt }),
  typed('ack', {
    tab: text(),
    chars: count({ min: 1, max: maxAckChars, integer: true }),
  }),
  typed('restart', { tab: text() }),
  typed('scrolled', { tab: text(), top: maybe(lineSchema) }),
  typed('selected', { tab: text(), selection: maybe(cellRangeSchema) }),
  typed('noGpu', {}),
  typed('newTab', {}),
  typed('openFolder', { folder: text() }),
  typed('browseFolders', {}),
  typed('forgetFolder', { folder: text() }),
);

export type TerminalToHost = Decoded<typeof terminalToHostDecoder>;

export type TerminalToWebview =
  | {
      readonly type: 'settings';
      readonly scrollback: number;
      readonly minimumContrastRatio: number;
      readonly windowsPty: WindowsPty | undefined;
    }
  | { readonly type: 'show'; readonly tab: string }
  | { readonly type: 'hide' }
  | { readonly type: 'closed'; readonly tab: string }
  | {
      readonly type: 'screen';
      readonly tab: string;
      readonly data: string;
      readonly exited: boolean;
      readonly top?: number;
      readonly selection?: CellRange;
    }
  | { readonly type: 'output'; readonly tab: string; readonly data: string }
  | { readonly type: 'exited'; readonly tab: string }
  | { readonly type: 'folders'; readonly folders: readonly string[] };

export type TerminalToWebviewOf<T extends TerminalToWebview['type']> = Extract<
  TerminalToWebview,
  { readonly type: T }
>;
