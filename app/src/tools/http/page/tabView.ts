import {
  textEncodings,
  type TextEncoding,
} from '../../../components/encodings/shared/textEncodings';
import type { ViewMode } from '../../../components/viewer/page/keymap';
import {
  count,
  flag,
  oneOf,
  optional,
  record,
  text,
} from '../../../lib/shared/schema';
import {
  plainSearch,
  searchOptionsSchema,
  type SearchOptions,
} from '../../../lib/shared/searchOptions';

export const leftSections = [
  'params',
  'body',
  'headers',
  'auth',
  'vars',
] as const;

export type LeftSection = (typeof leftSections)[number];

const rightSections = ['body', 'headers'] as const;

export type RightSection = (typeof rightSections)[number];

export type ResponseEncodingChoice = TextEncoding | 'auto';

const encodingChoices = [...textEncodings, 'auto'] as const;
const viewModes = [
  'text',
  'hex',
  'preview',
] as const satisfies readonly ViewMode[];

export interface HttpUiView {
  readonly leftSection: LeftSection;
  readonly rightSection: RightSection;
  readonly leftShare: number;
  readonly responseMode?: ViewMode;
  readonly responseEncoding?: ResponseEncodingChoice;
  readonly responseLanguage?: string;
  readonly responsePlace: number;
  readonly responseFinding: boolean;
  readonly responseQuery: string;
  readonly responseOptions: SearchOptions;
  readonly responseCurrent: number;
  readonly bodyFinding: boolean;
  readonly bodyReplacing: boolean;
  readonly bodyQuery: string;
  readonly bodyOptions: SearchOptions;
  readonly bodyReplacement: string;
}

export const defaultUiView: HttpUiView = {
  leftSection: 'params',
  rightSection: 'body',
  leftShare: 0.48,
  responsePlace: 0,
  responseFinding: false,
  responseQuery: '',
  responseOptions: plainSearch,
  responseCurrent: 0,
  bodyFinding: false,
  bodyReplacing: false,
  bodyQuery: '',
  bodyOptions: plainSearch,
  bodyReplacement: '',
};

export const httpViewSchema = record({
  leftSection: optional(oneOf(leftSections)),
  rightSection: optional(oneOf(rightSections)),
  leftShare: optional(count({ min: 0.2, max: 0.8 })),
  responseMode: optional(oneOf(viewModes)),
  responseEncoding: optional(oneOf(encodingChoices)),
  responseLanguage: optional(text()),
  responsePlace: optional(count({ min: 0, integer: true })),
  responseFinding: optional(flag()),
  responseQuery: optional(text()),
  responseOptions: optional(searchOptionsSchema),
  responseCurrent: optional(count({ min: 0, integer: true })),
  bodyFinding: optional(flag()),
  bodyReplacing: optional(flag()),
  bodyQuery: optional(text()),
  bodyOptions: optional(searchOptionsSchema),
  bodyReplacement: optional(text()),
});
