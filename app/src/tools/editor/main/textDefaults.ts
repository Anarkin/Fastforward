import * as path from 'node:path';
import type {
  EncodingSource,
  EndingSource,
  TextShown,
} from '../shared/protocol';
import type { TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { indentSizeOf, type EditorSettings } from '../shared/settings';
import { isLineEnding, type LineEnding } from '../shared/textMarks';
import {
  fileTabSizeOf,
  maxEditorConfigWidth,
  type EditorCharset,
  type EditorConfig,
} from '../../../lib/main/editorConfig';
import type { FileTabSize } from '../../../lib/shared/tabSize';
import type { GitEnding } from './gitEnding';

export interface TextDefaults {
  readonly ending: LineEnding;
  readonly encoding: TextEncoding;
  readonly bom: boolean;
  readonly indent?: string;
  readonly indentFile?: string;
  readonly fallbackIndent: string;
  readonly tabSize?: FileTabSize;
  readonly charsets: readonly CharsetSource[];
  readonly trimTrailingWhitespace?: true;
  readonly insertFinalNewline?: true;
}

export interface TextDefaultSources {
  readonly settings: EditorSettings;
  readonly editorConfig: (file: string) => Promise<EditorConfig>;
  readonly gitEnding: (file: string) => Promise<GitEnding | undefined>;
}

type CharsetSource = Extract<
  EncodingSource,
  { readonly kind: 'editorConfig' | 'settings' }
>;

interface NewTextSources {
  readonly endings: readonly EndingSource[];
  readonly charsets: readonly CharsetSource[];
}

const encodingsOfCharsets: Readonly<
  Record<EditorCharset, readonly [TextEncoding, boolean]>
> = {
  'utf-8': ['utf-8', false],
  'utf-8-bom': ['utf-8', true],
  'utf-16le': ['utf-16le', true],
  'utf-16be': ['utf-16be', true],
  latin1: ['windows-1252', false],
};

function indentOf(config: EditorConfig): string | undefined {
  if (config.indentStyle === 'tab') {
    return '\t';
  }
  if (config.indentStyle !== 'space' && config.indentSize === undefined) {
    return undefined;
  }
  const raw = config.indentSize ?? config.tabWidth ?? 4;
  const width = Number.isFinite(raw)
    ? Math.min(maxEditorConfigWidth, Math.max(1, Math.round(raw)))
    : 4;
  return ' '.repeat(width);
}

const charsetOf = (charset: EditorCharset) => {
  const [encoding, bom] = encodingsOfCharsets[charset];
  return { encoding, bom };
};

async function sourcesOf(
  file: string,
  asksGit: (config: EditorConfig) => boolean,
  { settings, editorConfig, gitEnding }: TextDefaultSources,
): Promise<{
  readonly config: EditorConfig;
  readonly sources: NewTextSources;
}> {
  const config = await editorConfig(file);
  const extension = path.extname(file).slice(1).toLowerCase();
  const rule = settings.files.find(({ extensions }) =>
    extensions.some((each) => each.toLowerCase() === extension),
  )?.endOfLine;
  const git = asksGit(config) ? await gitEnding(file) : undefined;
  return {
    config,
    sources: {
      endings: [
        {
          kind: 'editorConfig',
          ...(config.endOfLine !== undefined && { ending: config.endOfLine }),
          ...(config.setIn.endOfLine !== undefined && {
            file: config.setIn.endOfLine,
          }),
        },
        { kind: 'git', ...git },
        {
          kind: 'extension',
          extension,
          ...(isLineEnding(rule) && { ending: rule }),
        },
        { kind: 'settings', ending: settings.endOfLine },
      ],
      charsets: [
        {
          kind: 'editorConfig',
          ...(config.charset !== undefined && charsetOf(config.charset)),
          ...(config.setIn.charset !== undefined && {
            file: config.setIn.charset,
          }),
        },
        { kind: 'settings', ...charsetOf(settings.charset) },
      ],
    },
  };
}

export async function endingSourcesOf(
  file: string,
  of: TextDefaultSources,
): Promise<readonly EndingSource[]> {
  return (await sourcesOf(file, () => true, of)).sources.endings;
}

export async function textDefaultsOf(
  file: string,
  asksGit: boolean,
  of: TextDefaultSources,
): Promise<TextDefaults> {
  const { config, sources } = await sourcesOf(
    file,
    (read) => asksGit && read.endOfLine === undefined,
    of,
  );
  const { settings } = of;
  const ending =
    sources.endings.find((each) => each.ending !== undefined)?.ending ??
    settings.endOfLine;
  const charset = sources.charsets.find((each) => each.encoding !== undefined);
  const { encoding, bom } =
    charset?.encoding === undefined
      ? charsetOf(settings.charset)
      : { encoding: charset.encoding, bom: charset.bom === true };
  const indent = indentOf(config);
  const indentFile =
    indent === undefined
      ? undefined
      : indent === '\t'
        ? config.setIn.indentStyle
        : (config.setIn.indentSize ?? config.setIn.indentStyle);
  const tabSize = fileTabSizeOf(config);
  return {
    ending,
    encoding,
    bom,
    ...(indent !== undefined && { indent }),
    ...(indentFile !== undefined && { indentFile }),
    fallbackIndent:
      settings.indentStyle === 'tab'
        ? '\t'
        : ' '.repeat(indentSizeOf(settings.indentSize)),
    ...(tabSize !== undefined && { tabSize }),
    charsets: sources.charsets,
    ...(config.trimTrailingWhitespace === true && {
      trimTrailingWhitespace: true,
    }),
    ...(config.insertFinalNewline === true && { insertFinalNewline: true }),
  };
}

export type TextRules = Pick<
  TextShown,
  | 'indent'
  | 'indentFile'
  | 'fallbackIndent'
  | 'tabSize'
  | 'trimTrailingWhitespace'
  | 'insertFinalNewline'
>;

export const rulesOf = (defaults: TextDefaults | undefined) =>
  defaults === undefined
    ? {}
    : {
        rules: {
          ...(defaults.indent !== undefined && { indent: defaults.indent }),
          ...(defaults.indentFile !== undefined && {
            indentFile: defaults.indentFile,
          }),
          fallbackIndent: defaults.fallbackIndent,
          ...(defaults.tabSize !== undefined && { tabSize: defaults.tabSize }),
          ...(defaults.trimTrailingWhitespace === true && {
            trimTrailingWhitespace: true,
          }),
          ...(defaults.insertFinalNewline === true && {
            insertFinalNewline: true,
          }),
        } satisfies TextRules,
      };
