import { isElement } from '../../../lib/page/dom';
import { clicked } from '../../../lib/shared/keymap';
import { copySearch, soughtCopy } from '../../../lib/shared/textMatches';
import { viewerKeymap } from './keymap';
import { highlights, markdownMatches, textBlocks } from './markdownFind';

const occurrenceName = 'markdown-occurrence';

const blockOf = (node: Node | null): Element | null | undefined =>
  (node === null || isElement(node) ? node : node.parentElement)?.closest(
    textBlocks,
  );

export function selectedCopy(
  selection: Selection | null,
  root: Element,
): string | undefined {
  if (
    selection === null ||
    selection.isCollapsed ||
    !root.contains(selection.anchorNode) ||
    !root.contains(selection.focusNode) ||
    blockOf(selection.anchorNode) !== blockOf(selection.focusNode)
  ) {
    return undefined;
  }
  return soughtCopy(selection.toString());
}

function overlaps(copy: StaticRange, chosen: Range): boolean {
  const live = chosen.cloneRange();
  live.setStart(copy.startContainer, copy.startOffset);
  live.setEnd(copy.endContainer, copy.endOffset);
  return (
    live.compareBoundaryPoints(chosen.END_TO_START, chosen) < 0 &&
    chosen.compareBoundaryPoints(chosen.END_TO_START, live) < 0
  );
}

export function proseCopies(
  root: Element,
  codeOf: (element: Element) => string | undefined,
  copy: string | undefined,
  chosen?: Range,
): StaticRange[] {
  return copy === undefined
    ? []
    : markdownMatches(root, codeOf, copy, copySearch).flatMap((match) =>
        match.kind === 'prose' &&
        (chosen === undefined || !overlaps(match.range, chosen))
          ? [match.range]
          : [],
      );
}

export interface CopiesShown {
  readonly copied: (copy: string | undefined) => void;
}

export class MarkdownOccurrences {
  private copy: string | undefined;
  private marking = false;
  private inCode = false;
  private pressed = false;
  private settling = 0;

  constructor(
    private readonly root: HTMLElement,
    private readonly codeOf: (element: Element) => string | undefined,
    private readonly blocks: () => CopiesShown | undefined,
  ) {
    root.ownerDocument.addEventListener('selectionchange', this.selected);
    root.addEventListener('pointerdown', this.pressing);
    root.ownerDocument.addEventListener('pointerup', this.released);
  }

  private readonly pressing = (event: PointerEvent) => {
    if (clicked(viewerKeymap.selectText, event) !== undefined) {
      this.pressed = true;
      this.inCode = false;
      this.take(undefined);
    }
  };

  private readonly released = () => {
    if (this.pressed) {
      this.pressed = false;
      clearTimeout(this.settling);
      this.settling = window.setTimeout(this.selected);
    }
  };

  private readonly selected = () => {
    const selection = this.root.ownerDocument.getSelection();
    if (selection === null || this.pressed) {
      return;
    }
    if (selection.rangeCount > 0 && this.root.contains(selection.anchorNode)) {
      this.inCode = false;
      const copy = selectedCopy(selection, this.root);
      if (copy === undefined || copy !== this.copy) {
        this.take(copy);
      } else {
        this.show();
      }
    } else if (!this.inCode) {
      this.take(undefined);
    }
  };

  readonly chosen = (copy: string | undefined): void => {
    this.inCode = copy !== undefined;
    this.take(copy);
  };

  private take(copy: string | undefined): void {
    if (copy !== this.copy) {
      this.copy = copy;
      this.show();
    }
  }

  marks(marking: boolean): void {
    this.marking = marking;
    this.show();
  }

  show(): void {
    const copy = this.marking ? this.copy : undefined;
    const registry = highlights();
    if (registry !== undefined) {
      const selection = this.root.ownerDocument.getSelection();
      const ranges = proseCopies(
        this.root,
        this.codeOf,
        copy,
        selection !== null && selection.rangeCount > 0
          ? selection.getRangeAt(0)
          : undefined,
      );
      if (ranges.length > 0) {
        registry.set(occurrenceName, new Highlight(...ranges));
      } else {
        registry.delete(occurrenceName);
      }
    }
    this.blocks()?.copied(copy);
  }

  dispose(): void {
    clearTimeout(this.settling);
    this.root.removeEventListener('pointerdown', this.pressing);
    this.root.ownerDocument.removeEventListener('pointerup', this.released);
    this.root.ownerDocument.removeEventListener(
      'selectionchange',
      this.selected,
    );
    highlights()?.delete(occurrenceName);
  }
}
