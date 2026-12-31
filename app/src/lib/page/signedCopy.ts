import { clipboardText } from '../shared/clipboardText';

export const signedRegion = { 'data-signed': '' };

const region = '[data-signed]';

const sign = '[data-real]';

const elementNode = 1;

const textNode = 3;

const isElement = (node: Node): node is Element =>
  node.nodeType === elementNode;

const isText = (node: Node | null): node is Text => node?.nodeType === textNode;

function elementOf(node: Node): Element | null {
  return isElement(node) ? node : node.parentElement;
}

function isSignSelected(range: Range, span: HTMLElement, text: Text): boolean {
  if (!range.intersectsNode(text)) {
    return false;
  }
  if (range.startContainer === text && range.startOffset >= text.data.length) {
    return false;
  }
  if (range.endContainer === text && range.endOffset <= 0) {
    return false;
  }
  if (
    range.startContainer === span &&
    range.startOffset >= span.childNodes.length
  ) {
    return false;
  }
  if (range.endContainer === span && range.endOffset <= 0) {
    return false;
  }
  return true;
}

export function realText(selection: Selection): string {
  const shown = selection.toString();
  if (selection.rangeCount === 0) {
    return shown;
  }
  const range = selection.getRangeAt(0);
  const within = elementOf(range.commonAncestorContainer)?.closest(region);
  if (within === null || within === undefined) {
    return shown;
  }
  const entries = [...within.querySelectorAll<HTMLElement>(sign)].flatMap(
    (each) => {
      const text = each.firstChild;
      const real = each.dataset.real;
      return isText(text) &&
        real !== undefined &&
        isSignSelected(range, each, text)
        ? [{ text, drawn: text.data, real }]
        : [];
    },
  );
  if (entries.length === 0) {
    return shown;
  }
  const { startContainer, startOffset, endContainer, endOffset } = range;
  const backwards =
    selection.anchorNode === endContainer &&
    selection.anchorOffset === endOffset &&
    (startContainer !== endContainer || startOffset !== endOffset);
  const mutated = new Set(entries.map(({ text }) => text));
  try {
    for (const entry of entries) {
      entry.text.data = entry.real;
    }
    const adjustedStart =
      isText(startContainer) && mutated.has(startContainer) ? 0 : startOffset;
    const adjustedEnd =
      isText(endContainer) && mutated.has(endContainer)
        ? endContainer.data.length
        : endOffset;
    range.setStart(startContainer, adjustedStart);
    range.setEnd(endContainer, adjustedEnd);
    return selection.toString();
  } finally {
    for (const entry of entries) {
      entry.text.data = entry.drawn;
    }
    range.setStart(startContainer, startOffset);
    range.setEnd(endContainer, endOffset);
    if (backwards && typeof selection.setBaseAndExtent === 'function') {
      selection.setBaseAndExtent(
        endContainer,
        endOffset,
        startContainer,
        startOffset,
      );
    }
  }
}

export function copyReal(event: ClipboardEvent): void {
  const selection = document.getSelection();
  const focused = document.activeElement;
  if (
    event.defaultPrevented ||
    event.clipboardData === null ||
    selection === null ||
    selection.isCollapsed ||
    focused instanceof HTMLInputElement ||
    focused instanceof HTMLTextAreaElement
  ) {
    return;
  }
  const shown = selection.toString();
  const real = realText(selection);
  if (real !== shown) {
    event.clipboardData.setData(
      'text/plain',
      clipboardText(real, document.documentElement.dataset.platform),
    );
    event.preventDefault();
  }
}
