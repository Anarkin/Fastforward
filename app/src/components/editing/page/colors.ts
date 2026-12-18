import { StateEffect, type Extension, type Text } from '@codemirror/state';
import {
  surfacePlugin,
  type EditorSurface,
  type SurfacePart,
  type SurfaceUpdate,
} from './surface';
import type {
  Colorer,
  EditedColors,
} from '../../../components/syntax/page/colorer';
import { partLines } from '../../../components/syntax/page/parts';
import { replacedIn } from '../../../lib/page/replacedIn';
import type { SyntaxRange } from '../../../components/syntax/page/engine';

const recolored = StateEffect.define();

function linesOf(doc: Text, first: number, last: number): string[] {
  const lines: string[] = [];
  for (let number = first + 1; number <= last + 1; number++) {
    lines.push(doc.line(number).text);
  }
  return lines;
}

export interface LineEdit {
  readonly from: number;
  readonly removed: number;
  readonly lines: readonly string[];
}

export function lineEdit(
  update: Pick<SurfaceUpdate, 'changes' | 'startState' | 'state'>,
): LineEdit | undefined {
  let fromA = Infinity;
  let toA = -Infinity;
  let toB = -Infinity;
  update.changes.iterChangedRanges(
    (changedFromA, changedToA, _fromB, changedToB) => {
      fromA = Math.min(fromA, changedFromA);
      toA = Math.max(toA, changedToA);
      toB = Math.max(toB, changedToB);
    },
  );
  if (fromA === Infinity) {
    return undefined;
  }
  const before = update.startState.doc;
  const after = update.state.doc;
  const from = before.lineAt(fromA).number - 1;
  const lastBefore = before.lineAt(toA).number - 1;
  const lastAfter = after.lineAt(toB).number - 1;
  return {
    from,
    removed: lastBefore - from + 1,
    lines: linesOf(after, from, lastAfter),
  };
}

interface LineSpan {
  readonly from: number;
  readonly count: number;
}

export function linesMeet(
  { from, count }: LineSpan,
  shown: { readonly first: number; readonly last: number },
): boolean {
  return count > 0 && from <= shown.last && from + count > shown.first;
}

function shownLines(view: EditorSurface): { first: number; last: number } {
  const { doc } = view.state;
  const { from, to } = view.viewport;
  return {
    first: doc.lineAt(from).number - 1,
    last: doc.lineAt(to).number - 1,
  };
}

const uncolored: EditedColors = { edit: () => {}, stop: () => {} };

type ColoredLines = (readonly SyntaxRange[] | undefined)[];

const coloredTexts = new WeakMap<
  Text,
  { readonly language: string; readonly lines: ColoredLines }
>();

export function coloredLinesOf(
  doc: Text,
  language: string,
): ColoredLines | undefined {
  const kept = coloredTexts.get(doc);
  return kept?.language === language && kept.lines.length === doc.lines
    ? [...kept.lines]
    : undefined;
}

export function keepColoredLines(
  doc: Text,
  language: string,
  lines: ColoredLines,
): void {
  coloredTexts.set(doc, { language, lines });
}

const shownColors = new WeakMap<EditorSurface, Colors>();

const maxReconnects = 3;

function utf8Length(text: string): number {
  let bytes = 0;
  for (let i = 0; i < text.length; i++) {
    const code = text.charCodeAt(i);
    if (code < 0x80) {
      bytes += 1;
    } else if (code < 0x800) {
      bytes += 2;
    } else if (
      code >= 0xd800 &&
      code <= 0xdbff &&
      i + 1 < text.length &&
      text.charCodeAt(i + 1) >= 0xdc00 &&
      text.charCodeAt(i + 1) <= 0xdfff
    ) {
      bytes += 4;
      i += 1;
    } else {
      bytes += 3;
    }
  }
  return bytes;
}

function docUtf8Bytes(doc: Text): number {
  let bytes = Math.max(0, doc.lines - 1);
  for (let line = 1; line <= doc.lines; line++) {
    bytes += utf8Length(doc.line(line).text);
  }
  return bytes;
}

class Colors implements SurfacePart {
  private lines: ColoredLines;
  private session: EditedColors = uncolored;
  private active = false;
  private unsupported = false;
  private destroyed = false;
  private attempt = 0;
  private reconnects = 0;
  private docBytes: number;
  colored = 0;

  constructor(
    private readonly view: EditorSurface,
    private readonly getColorer: () => Colorer,
    private readonly language: string,
    private readonly limit: number,
  ) {
    const { doc } = view.state;
    this.docBytes = docUtf8Bytes(doc);
    this.lines =
      this.docBytes > limit
        ? Array.from({ length: doc.lines }, () => undefined)
        : (coloredLinesOf(doc, language) ??
          Array.from({ length: doc.lines }, () => undefined));
    if (this.docBytes <= limit) {
      this.start(getColorer());
    }
    shownColors.set(view, this);
  }

  rangesOf(line: number): readonly SyntaxRange[] | undefined {
    return this.lines[line - 1];
  }

  private start(colorer: Colorer): void {
    const { view, language } = this;
    const { doc } = view.state;
    const current = ++this.attempt;
    this.active = true;
    const made = colorer.colorEdited(
      language,
      linesOf(doc, 0, doc.lines - 1),
      (part) => {
        if (this.destroyed || this.attempt !== current) {
          return;
        }
        if (part === undefined) {
          this.active = false;
          this.session = uncolored;
          const nextColorer = this.getColorer();
          if (
            nextColorer !== colorer &&
            this.reconnects < maxReconnects &&
            this.docBytes <= this.limit
          ) {
            this.reconnects += 1;
            this.start(nextColorer);
          } else {
            this.unsupported = true;
          }
          return;
        }
        this.reconnects = 0;
        const lines = partLines(part);
        lines.forEach((ranges, index) => {
          this.lines[part.from + index] = ranges;
        });
        this.colored += 1;
        if (
          linesMeet({ from: part.from, count: lines.length }, shownLines(view))
        ) {
          view.dispatch({ effects: recolored.of(null) });
        }
      },
    );
    if (this.attempt === current && this.active) {
      this.session = made;
    }
  }

  private stopSession(): void {
    this.attempt += 1;
    this.session.stop();
    this.session = uncolored;
    this.active = false;
  }

  update(update: SurfaceUpdate): void {
    const edit = update.docChanged ? lineEdit(update) : undefined;
    if (edit !== undefined) {
      update.changes.iterChanges((fromA, toA, _fromB, _toB, inserted) => {
        const removed = update.startState.doc.sliceString(fromA, toA);
        const added = inserted.toString();
        this.docBytes += utf8Length(added) - utf8Length(removed);
      });
      if (this.docBytes < 0) {
        this.docBytes = docUtf8Bytes(update.state.doc);
      }
      this.lines = replacedIn(
        this.lines,
        edit.from,
        edit.removed,
        edit.lines.map((_, at) =>
          at < edit.removed ? this.lines[edit.from + at] : undefined,
        ),
      );
      if (this.docBytes > this.limit) {
        if (this.active) {
          this.stopSession();
        }
        this.lines.fill(undefined);
        return;
      }
      if (!this.active) {
        if (!this.unsupported) {
          this.start(this.getColorer());
        }
        return;
      }
      this.session.edit(edit.from, edit.removed, edit.lines);
    }
  }

  destroy(): void {
    this.destroyed = true;
    this.stopSession();
    if (this.docBytes <= this.limit) {
      keepColoredLines(this.view.state.doc, this.language, this.lines);
    }
    if (shownColors.get(this.view) === this) {
      shownColors.delete(this.view);
    }
  }
}

export interface ColorsShown {
  readonly rangesOf: (line: number) => readonly SyntaxRange[] | undefined;
  readonly stamp: unknown;
}

const uncoloredView: ColorsShown = { rangesOf: () => undefined, stamp: 0 };

export function colorsShown(view: EditorSurface): ColorsShown {
  const colors = shownColors.get(view);
  return colors === undefined
    ? uncoloredView
    : {
        rangesOf: (line) => colors.rangesOf(line),
        stamp: `${colors.colored}`,
      };
}

export function syntaxColors(
  language: string | undefined,
  colorer: () => Colorer,
  limit: number,
): Extension {
  return language === undefined
    ? []
    : surfacePlugin((view) => new Colors(view, colorer, language, limit));
}
