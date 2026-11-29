import { copySearch, soughtCopy } from '../../../lib/shared/textMatches';
import {
  highlights,
  isElement,
  markdownMatches,
  textBlocks,
} from './markdownFind';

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

export function proseCopies(
  root: Element,
  codeOf: (element: Element) => string | undefined,
  copy: string | undefined,
): StaticRange[] {
  return copy === undefined
    ? []
    : markdownMatches(root, codeOf, copy, copySearch).flatMap((match) =>
        match.kind === 'prose' ? [match.range] : [],
      );
}

export interface CopiesShown {
  readonly copied: (copy: string | undefined) => void;
}

export class MarkdownOccurrences {
  private copy: string | undefined;
  private marking = false;
  private inCode = false;

  constructor(
    private readonly root: HTMLElement,
    private readonly codeOf: (element: Element) => string | undefined,
    private readonly blocks: () => CopiesShown | undefined,
  ) {
    root.ownerDocument.addEventListener('selectionchange', this.selected);
  }

  private readonly selected = () => {
    const selection = this.root.ownerDocument.getSelection();
    if (selection === null) {
      return;
    }
    if (selection.rangeCount > 0 && this.root.contains(selection.anchorNode)) {
      this.inCode = false;
      this.take(selectedCopy(selection, this.root));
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
      const ranges = proseCopies(this.root, this.codeOf, copy);
      if (ranges.length > 0) {
        registry.set(occurrenceName, new Highlight(...ranges));
      } else {
        registry.delete(occurrenceName);
      }
    }
    this.blocks()?.copied(copy);
  }

  dispose(): void {
    this.root.ownerDocument.removeEventListener(
      'selectionchange',
      this.selected,
    );
    highlights()?.delete(occurrenceName);
  }
}
