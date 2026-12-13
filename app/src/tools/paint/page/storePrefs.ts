import type { PaintFont, PaintObject } from '../shared/objects';
import type { Source } from './state';

function activeObjectOf(state: Source): PaintObject | undefined {
  if (state.tab === undefined) {
    return undefined;
  }
  const entry = state.tabs.get(state.tab);
  const targetId = entry?.editingTextId ?? entry?.selectedId;
  if (targetId === undefined) {
    return undefined;
  }
  return entry?.history?.present.objects.find((each) => each.id === targetId);
}

export function stateForColor(
  state: Source,
  color: string,
): Partial<Source> | Source {
  const active = activeObjectOf(state);
  if (active?.type === 'pencil') {
    return state.pencil.color === color
      ? state
      : { pencil: { ...state.pencil, color } };
  }
  if (active?.type === 'fill') {
    return state.fill.color === color
      ? state
      : { fill: { ...state.fill, color } };
  }
  if (active?.type === 'box') {
    if (active.borderWidth === 0) {
      return state.text.color === color
        ? state
        : { text: { ...state.text, color } };
    }
    return state.rectangle.color === color
      ? state
      : { rectangle: { ...state.rectangle, color } };
  }
  if (state.tool === 'pencil') {
    return state.pencil.color === color
      ? state
      : { pencil: { ...state.pencil, color } };
  }
  if (state.tool === 'text') {
    return state.text.color === color
      ? state
      : { text: { ...state.text, color } };
  }
  if (state.tool === 'rectangle') {
    return state.rectangle.color === color
      ? state
      : { rectangle: { ...state.rectangle, color } };
  }
  if (state.tool === 'fill') {
    return state.fill.color === color
      ? state
      : { fill: { ...state.fill, color } };
  }
  return state;
}

export function stateForStrokeWidth(
  state: Source,
  strokeWidth: number,
): Partial<Source> | Source {
  const active = activeObjectOf(state);
  if (active?.type === 'pencil') {
    return state.pencil.strokeWidth === strokeWidth
      ? state
      : { pencil: { ...state.pencil, strokeWidth } };
  }
  if (active?.type === 'box' && active.borderWidth > 0) {
    return state.rectangle.strokeWidth === strokeWidth
      ? state
      : { rectangle: { ...state.rectangle, strokeWidth } };
  }
  if (state.tool === 'pencil') {
    return state.pencil.strokeWidth === strokeWidth
      ? state
      : { pencil: { ...state.pencil, strokeWidth } };
  }
  if (state.tool === 'rectangle') {
    return state.rectangle.strokeWidth === strokeWidth
      ? state
      : { rectangle: { ...state.rectangle, strokeWidth } };
  }
  return state;
}

export function stateForFont(
  state: Source,
  font: PaintFont,
): Partial<Source> | Source {
  return state.text.font === font ? state : { text: { ...state.text, font } };
}

export function stateForFontSizeEm(
  state: Source,
  fontSizeEm: number,
): Partial<Source> | Source {
  return state.text.fontSizeEm === fontSizeEm
    ? state
    : { text: { ...state.text, fontSizeEm } };
}
