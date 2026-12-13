import { closeBrackets } from '@codemirror/autocomplete';
import { history, historyField } from '@codemirror/commands';
import {
  Compartment,
  EditorState,
  Text,
  type Extension,
} from '@codemirror/state';
import {
  linesWrapped,
  surfaceUpdated,
  type SurfaceUpdate,
} from '../../../components/editing/page/surface';
import { textInput } from '../../../components/editing/page/textInput';
import { bracketsClose } from '../../../components/editing/page/typed';
import type { Sentence } from '../../../lib/shared/sentences';
import { syntaxColors } from '../../../components/editing/page/colors';
import { appSelection } from '../../../components/editing/page/selection';
import {
  appTextLook,
  blanksShown,
} from '../../../components/editing/page/text';
import { rowScrolling } from '../../../components/editing/page/scroll';
import type { ScrollSettings } from '../../../lib/page/scrollSettings';
import { colorer } from '../../../components/syntax/page/colorer';
import { type CellTable } from '../../../lib/page/cellTable';
import { editorFind } from '../../../components/editing/page/find';
import { findTicks } from '../../../components/editing/page/findTicks';
import { editorOccurrences } from '../../../components/editing/page/occurrences';
import { commentsOf } from '../../../components/editing/page/comments';
import { keyPressed } from '../../../lib/page/shortcuts';
import { editorKeys } from '../../../components/editing/page/commands';
import {
  indentField,
  indentRulesField,
  indentionOf,
  linesIndentField,
} from '../../../components/editing/page/indent';
import { savingRulesField, savingRulesOf, sinceSavedField } from './saving';
import { editorKeymap } from './keymap';
import {
  type EditorToWebviewOf,
  type TextShown,
  type EncodingSource,
  type EndingSource,
} from '../shared/protocol';
import { maxColoredBytes } from '../../../components/syntax/shared/colorLimit';
import { type TextEncoding } from '../../../components/encodings/shared/textEncodings';
import { endingsField, endingsFrom, endingsUndone } from './endings';
import { keptField, keptFrom, keptUndone } from './undecodedBytes';
import { movedLinesKept } from './movedLines';
import { historyEffectsToJson, restoreHistoryEffects } from './historyEffects';
import { type Encoded } from './encodings';
import { type EditorPlace } from '../../../components/editing/page/place';
import { isRecord, ownPropertyOf } from '../../../lib/shared/objects';
import type { CursorLook } from '../../../lib/shared/cursorSettings';

export interface EditedTab {
  readonly tab: string;
  readonly file: string;
  readonly version: number | undefined;
  readonly generation: number | undefined;
  readonly encoding: TextEncoding | undefined;
  readonly bom: boolean;
  readonly onDisk: Encoded | undefined;
  readonly changed: boolean;
  readonly readOnly: boolean;
  readonly made: boolean;
  readonly size: number | undefined;
  readonly error: Sentence | undefined;
  readonly endingSources: readonly EndingSource[] | undefined;
  readonly encodingSources: readonly EncodingSource[] | undefined;
}

export type ToEditor = EditorToWebviewOf<
  'editedText' | 'textSaved' | 'askOverwrite' | 'askChangedOnDisk'
>;

export const stateKeepDelay = 300;

export const occurrencesMarked = (on: boolean): Extension =>
  on ? editorOccurrences : [];

export const bracketsClosed: Extension = [
  closeBrackets(),
  bracketsClose.of(true),
];

export const wrappedLines = (wrapped: boolean): Extension =>
  wrapped ? linesWrapped.of(true) : [];

interface EditorKeyActions {
  readonly save: () => void;
  readonly find: () => void;
  readonly replace: () => void;
  readonly goToLine: () => void;
  readonly close: () => void;
  readonly view: () => void;
  readonly compare: () => void;
  readonly openHttp?: () => boolean;
}

export interface EditorParts {
  readonly table: CellTable;
  readonly readOnly: boolean;
  readonly wrapping: Compartment;
  readonly wordWrap: boolean;
  readonly blanking: Compartment;
  readonly showWhitespace: boolean;
  readonly closing: Compartment;
  readonly closesBrackets: boolean;
  readonly occurring: Compartment;
  readonly marksOccurrences: boolean;
  readonly coloring: Compartment;
  readonly colors: Extension;
  readonly keys: EditorKeyActions;
  readonly scrolling: () => ScrollSettings;
  readonly cursor: CursorLook;
  readonly onUpdate: (update: SurfaceUpdate) => void;
}

export function extensionsOf({
  table,
  readOnly,
  wrapping,
  wordWrap,
  blanking,
  showWhitespace,
  closing,
  closesBrackets,
  occurring,
  marksOccurrences,
  coloring,
  colors,
  keys,
  scrolling,
  cursor,
  onUpdate,
}: EditorParts): Extension {
  return [
    coloring.of(colors),
    appTextLook(table),
    appSelection(editorKeymap.rowEnd, cursor),
    history(),
    endingsUndone,
    keptUndone,
    movedLinesKept,
    editorFind,
    findTicks,
    occurring.of(occurrencesMarked(marksOccurrences)),
    wrapping.of(wrappedLines(wordWrap)),
    blanking.of(blanksShown.of(showWhitespace)),
    closing.of(closesBrackets ? bracketsClosed : []),
    EditorState.readOnly.of(readOnly),
    editorKeys({
      find: keys.find,
      replace: keys.replace,
      close: keys.close,
      onKeyDown: (event) => {
        if (
          keyPressed(editorKeymap.openHttp, event) !== undefined &&
          keys.openHttp?.() === true
        ) {
          return true;
        }
        const action =
          keyPressed(editorKeymap.save, event) !== undefined
            ? keys.save
            : keyPressed(editorKeymap.goToLine, event) !== undefined
              ? keys.goToLine
              : keyPressed(editorKeymap.viewEdited, event) !== undefined
                ? keys.view
                : keyPressed(editorKeymap.compareVersions, event) !== undefined
                  ? keys.compare
                  : undefined;
        if (action === undefined) {
          return false;
        }
        action();
        return true;
      },
    }),
    rowScrolling(scrolling),
    textInput,
    surfaceUpdated.of(onUpdate),
  ];
}

export function stateOf(
  shown: TextShown,
  kept: unknown,
  extensions: Extension,
): EditorState {
  const doc = Text.of(shown.text.split(lineBreak));
  const all = [
    extensions,
    endingsFrom(doc, shown),
    keptFrom(doc, shown),
    indentionOf(doc, {
      ...(shown.indent !== undefined && { indent: shown.indent }),
      ...(shown.indentFile !== undefined && { indentFile: shown.indentFile }),
      ...(shown.fallbackIndent !== undefined && {
        fallbackIndent: shown.fallbackIndent,
      }),
      ...(shown.tabSize !== undefined && { tabSize: shown.tabSize }),
    }),
    sinceSavedField,
    savingRulesOf(shown),
  ];
  if (typeof kept === 'object' && kept !== null) {
    try {
      const hasSinceSaved =
        isRecord(kept) && ownPropertyOf(kept, 'sinceSaved') !== undefined;
      const restored = EditorState.fromJSON(
        { ...kept, doc: shown.text },
        { extensions: all },
        {
          history: historyField,
          ...(hasSinceSaved && { sinceSaved: sinceSavedField }),
        },
      );
      restoreHistoryEffects(restored, kept);
      return restored;
    } catch {
      return EditorState.create({ doc, extensions: all });
    }
  }
  return EditorState.create({ doc, extensions: all });
}

export function settingsKept(
  state: EditorState,
  replaced: EditorState,
  compartments: readonly Compartment[],
): EditorState {
  return state.update({
    effects: compartments.map((compartment) =>
      compartment.reconfigure(compartment.get(replaced) ?? []),
    ),
  }).state;
}

export const lineBreak = String.fromCharCode(10);

export function keptJson(
  state: EditorState,
  place: EditorPlace | undefined,
): unknown {
  const json: unknown = state.toJSON({
    history: historyField,
    sinceSaved: sinceSavedField,
  });
  if (!isRecord(json)) {
    return undefined;
  }
  const sinceSaved = ownPropertyOf(json, 'sinceSaved');
  const historyEffects = historyEffectsToJson(state);
  return {
    selection: ownPropertyOf(json, 'selection'),
    history: ownPropertyOf(json, 'history'),
    ...(sinceSaved !== undefined && { sinceSaved }),
    ...(historyEffects !== undefined && { historyEffects }),
    ...(place !== undefined && { place }),
  };
}

export const colorsOf = (
  language: string | undefined,
  on: boolean,
): Extension => [
  on ? syntaxColors(language, colorer, maxColoredBytes) : [],
  commentsOf(language),
];

export const fieldsKept = [
  endingsField,
  keptField,
  indentRulesField,
  linesIndentField,
  indentField,
  sinceSavedField,
  savingRulesField,
];
