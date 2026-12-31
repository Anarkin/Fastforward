import type { ScreenRow } from './lines';
import { reachEvery, rowsReached } from '../../../lib/page/dragReach';
import { soughtCopy } from '../../../lib/shared/textMatches';
import type { ShownRows } from './cellPainting';
import {
  heldRows,
  placedUnder,
  placeUnder,
  pressed,
  stillHeld,
} from './cellPointing';
import {
  before,
  grippedReach,
  isEmpty,
  keptText,
  ordered,
  type KeptText,
  type TextPlace,
  type TextSelection,
} from './textSelection';
import { clipboardText } from '../../../lib/shared/clipboardText';
import { released } from '../../../lib/shared/keymap';

export interface Selecting {
  readonly shown: () => ShownRows | undefined;
  readonly held: () => readonly ScreenRow[];
  readonly partial: () => boolean;
  readonly unread?: () => boolean;
  readonly cell: () => { readonly advance: number; readonly rowHeight: number };
  readonly area: () => DOMRect | undefined;
  readonly pressedAs: (press: MouseEvent) => 'start' | 'extend' | undefined;
  readonly changed: () => void;
  readonly began: () => void;
  readonly chosen: (copy: string | undefined) => void;
  readonly kept?: (kept: KeptText | undefined) => void;
  readonly move: (rows: number) => void;
  readonly copiedWhole?: () => void;
}

const samePlace = (one: TextPlace, other: TextPlace): boolean =>
  one.start === other.start && one.char === other.char;

const sameSelection = (
  one: TextSelection | undefined,
  other: TextSelection | undefined,
): boolean =>
  one === other ||
  (one !== undefined &&
    other !== undefined &&
    samePlace(one.anchor, other.anchor) &&
    samePlace(one.focus, other.focus));

export class CellSelecting {
  selection: TextSelection | undefined;
  private dragging = false;
  private heldButton = false;
  private pointer = { x: 0, y: 0 };
  private reaching: ReturnType<typeof setInterval> | undefined;
  private reachRows = 0;
  private told: string | undefined;
  private kept: KeptText | undefined;
  private whole: TextSelection | undefined;
  private grip:
    | {
        readonly clicks: number;
        readonly first: TextPlace;
        readonly last: TextPlace;
      }
    | undefined;

  constructor(
    private readonly host: HTMLElement,
    private readonly canvas: HTMLCanvasElement,
    private readonly on: Selecting,
  ) {
    host.addEventListener('mousedown', this.down);
    host.ownerDocument.addEventListener('copy', this.copy);
  }

  private under(): ReturnType<typeof placeUnder> {
    const shown = this.on.shown();
    if (shown === undefined) {
      return undefined;
    }
    const box = this.canvas.getBoundingClientRect();
    const scale = box.width > 0 ? this.canvas.width / box.width : 1;
    const { advance, rowHeight } = this.on.cell();
    return placeUnder(
      shown,
      advance,
      rowHeight,
      (this.pointer.x - box.left) * scale,
      (this.pointer.y - box.top) * scale,
    );
  }

  private textOf(selection: TextSelection): string | undefined {
    const shape = this.on.shown()?.shape;
    return keptText(
      this.kept,
      selection,
      heldRows(this.on.held()),
      shape?.text,
    );
  }

  private taken(selection: TextSelection): TextSelection {
    const text = this.textOf(selection);
    const taken =
      text === undefined
        ? { anchor: selection.focus, focus: selection.focus }
        : selection;
    this.kept = { selection: taken, text: text ?? '' };
    return taken;
  }

  private select(selection: TextSelection | undefined): void {
    this.whole = undefined;
    if (selection === undefined) {
      this.selection = undefined;
      this.kept = undefined;
    } else if (this.dragging && !this.on.partial()) {
      this.selection = selection;
      this.kept = undefined;
    } else {
      this.selection = this.taken(selection);
    }
    this.on.changed();
    this.tell();
    if (!this.dragging) {
      this.on.kept?.(this.kept);
    }
  }

  selectAll(selection: TextSelection, text: string | undefined): void {
    this.selection = selection;
    this.kept = text === undefined ? undefined : { selection, text };
    this.whole = text === undefined ? selection : undefined;
    this.on.changed();
    this.tell();
    this.on.kept?.(this.kept);
  }

  restore(kept: KeptText | undefined): void {
    this.whole = undefined;
    this.selection = kept?.selection;
    this.kept = kept;
    this.on.changed();
    const copy = this.copyOf();
    if (copy !== this.told) {
      this.told = copy;
      this.on.chosen(copy);
    }
  }

  private copied(): string | undefined {
    const { selection } = this;
    const text =
      selection === undefined || isEmpty(selection)
        ? undefined
        : this.textOf(selection);
    const shape = this.on.shown()?.shape;
    return text === undefined || selection === undefined || shape === undefined
      ? text
      : shape.clip(text, selection, heldRows(this.on.held()));
  }

  private copyOf(): string | undefined {
    const { selection } = this;
    const shape = this.on.shown()?.shape;
    if (shape !== undefined) {
      return selection === undefined || isEmpty(selection)
        ? undefined
        : shape.sought(selection, heldRows(this.on.held()));
    }
    const oneRow =
      selection !== undefined &&
      ordered(selection).first.start === ordered(selection).last.start;
    return oneRow ? soughtCopy(this.kept?.text ?? '') : undefined;
  }

  private tell(): void {
    const copy = this.dragging ? undefined : this.copyOf();
    if (copy === this.told) {
      return;
    }
    this.told = copy;
    this.on.chosen(copy);
  }

  private readonly down = (press: MouseEvent) => {
    const way = this.on.pressedAs(press);
    if (way === undefined) {
      return;
    }
    this.pointer = { x: press.clientX, y: press.clientY };
    const under = this.under();
    if (under === undefined) {
      return;
    }
    const extending = way === 'extend';
    clearInterval(this.reaching);
    this.reaching = undefined;
    this.reachRows = 0;
    this.on.began();
    this.dragging = true;
    this.heldButton = !released(press);
    const chosen = pressed(
      this.selection,
      under,
      press.detail,
      extending,
      this.on.shown()?.shape,
    );
    this.grip =
      extending || press.detail < 2
        ? undefined
        : { clicks: press.detail, ...ordered(chosen) };
    this.select(chosen);
    const page = this.host.ownerDocument;
    page.addEventListener('mousemove', this.moved);
    page.addEventListener('mouseup', this.up);
    page.defaultView?.addEventListener('blur', this.up);
  };

  private reached(
    under: NonNullable<ReturnType<typeof placeUnder>>,
    anchor: TextPlace,
  ): TextSelection {
    const { grip } = this;
    const shape = this.on.shown()?.shape;
    if (grip === undefined) {
      return { anchor, focus: placedUnder(under, anchor, shape) };
    }
    return grippedReach(
      grip,
      ordered(pressed(undefined, under, grip.clicks, false, shape, grip.first)),
      before,
    );
  }

  private refocus(): void {
    const under = this.under();
    if (this.selection === undefined || under === undefined) {
      return;
    }
    const next = this.reached(under, this.selection.anchor);
    if (!sameSelection(this.selection, next)) {
      this.select(next);
    }
  }

  refocusDrag(): void {
    if (this.dragging) {
      this.refocus();
    }
  }

  private readonly moved = (pointer: MouseEvent) => {
    if (!this.dragging) {
      return;
    }
    if (this.heldButton && released(pointer)) {
      this.up();
      return;
    }
    this.pointer = { x: pointer.clientX, y: pointer.clientY };
    this.refocus();
    const area = this.on.area();
    const { rowHeight } = this.on.cell();
    const box = this.canvas.getBoundingClientRect();
    const scale = box.width > 0 ? this.canvas.width / box.width : 1;
    const rows =
      area === undefined
        ? 0
        : rowsReached(
            pointer.clientY - area.top,
            0,
            area.height,
            rowHeight / scale,
          );
    if (rows === 0) {
      clearInterval(this.reaching);
      this.reaching = undefined;
      this.reachRows = 0;
    } else {
      this.reachRows = rows;
      this.reaching ??= setInterval(
        () => this.on.move(this.reachRows),
        reachEvery,
      );
    }
  };

  private readonly up = () => {
    const dragged = this.dragging;
    this.dragging = false;
    this.heldButton = false;
    this.grip = undefined;
    clearInterval(this.reaching);
    this.reaching = undefined;
    this.reachRows = 0;
    const page = this.host.ownerDocument;
    page.removeEventListener('mousemove', this.moved);
    page.removeEventListener('mouseup', this.up);
    page.defaultView?.removeEventListener('blur', this.up);
    if (dragged) {
      if (this.selection !== undefined && this.kept === undefined) {
        const prior = this.selection;
        this.selection = this.taken(prior);
        if (!sameSelection(prior, this.selection)) {
          this.on.changed();
        }
      }
      this.on.kept?.(this.kept);
      this.tell();
    }
  };

  private readonly copy = (copying: ClipboardEvent) => {
    if (this.host.ownerDocument.activeElement?.contains(this.host) !== true) {
      return;
    }
    if (this.whole !== undefined && this.whole === this.selection) {
      copying.preventDefault();
      this.on.copiedWhole?.();
      return;
    }
    const copied = this.copied();
    if (copied === undefined) {
      return;
    }
    copying.preventDefault();
    copying.clipboardData?.setData(
      'text/plain',
      clipboardText(
        copied,
        this.host.ownerDocument.documentElement.dataset.platform,
      ),
    );
  };

  clear(): void {
    if (this.selection !== undefined) {
      this.select(undefined);
    }
  }

  rowsChanged(versionChanged = false): void {
    const { selection } = this;
    if (selection === undefined) {
      return;
    }
    const held = this.on.held();
    const unread = this.on.unread?.() === true;
    const whole = !this.on.partial();
    const unverified =
      versionChanged &&
      !unread &&
      (this.whole !== undefined || !stillHeld(selection, held));
    if (
      (held.length === 0 && !unread) ||
      unverified ||
      (whole && !stillHeld(selection, held)) ||
      (!this.dragging &&
        !unread &&
        this.kept !== undefined &&
        this.textOf(selection) !== this.kept.text)
    ) {
      this.select(undefined);
    } else if (this.dragging) {
      const under = this.under();
      if (under !== undefined) {
        const next = this.reached(under, selection.anchor);
        if (whole) {
          this.selection = next;
          this.kept = undefined;
        } else {
          this.selection = this.taken(next);
        }
      }
    } else if (versionChanged && !unread && this.kept !== undefined) {
      this.on.kept?.(this.kept);
    }
  }

  dispose(): void {
    this.up();
    this.host.removeEventListener('mousedown', this.down);
    this.host.ownerDocument.removeEventListener('copy', this.copy);
  }
}
