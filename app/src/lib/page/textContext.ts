import { propertyOf } from '../shared/objects';

export interface TextUpdate extends Event {
  readonly updateRangeStart: number;
  readonly updateRangeEnd: number;
  readonly text: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
}

export interface CharacterBoundsUpdate extends Event {
  readonly rangeStart: number;
  readonly rangeEnd: number;
}

interface TextContextEvents {
  readonly textupdate: TextUpdate;
  readonly characterboundsupdate: CharacterBoundsUpdate;
  readonly compositionstart: Event;
  readonly compositionend: Event;
}

export interface TextContext {
  readonly text: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
  updateText(rangeStart: number, rangeEnd: number, text: string): void;
  updateSelection(start: number, end: number): void;
  updateControlBounds(bounds: DOMRect): void;
  updateSelectionBounds(bounds: DOMRect): void;
  updateCharacterBounds(rangeStart: number, bounds: DOMRect[]): void;
  characterBounds(): DOMRect[];
  addEventListener<Kind extends keyof TextContextEvents>(
    kind: Kind,
    listener: (event: TextContextEvents[Kind]) => void,
  ): void;
  removeEventListener<Kind extends keyof TextContextEvents>(
    kind: Kind,
    listener: (event: TextContextEvents[Kind]) => void,
  ): void;
}

interface TextContextInit {
  readonly text: string;
  readonly selectionStart: number;
  readonly selectionEnd: number;
}

type TextContextConstructor = new (init: TextContextInit) => TextContext;

function isTextContextConstructor(
  value: unknown,
): value is TextContextConstructor {
  return typeof value === 'function';
}

export function textContextIn(
  element: HTMLElement,
  init: TextContextInit,
): TextContext | undefined {
  const Context = propertyOf(element.ownerDocument.defaultView, 'EditContext');
  if (!isTextContextConstructor(Context)) {
    return undefined;
  }
  const context = new Context(init);
  Reflect.set(element, 'editContext', context);
  element.style.caretColor = 'transparent';
  return context;
}

export function detachTextContext(
  element: HTMLElement,
  context: TextContext,
): void {
  if (propertyOf(element, 'editContext') === context) {
    Reflect.set(element, 'editContext', null);
  }
}

export const takesText = (element: HTMLElement): boolean =>
  (propertyOf(element, 'editContext') ?? null) !== null;
